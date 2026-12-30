/**
 * Story 456: the block editors refuse what Umbraco's refuse, on validate and on save,
 * at Umbraco's paths and in its words; what was stored before keeps rendering and is
 * listed ahead of its next save; imports are held to the same rules before anything is
 * written; and a block that varies by culture saves, publishes, reads and renders per
 * culture.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DataTypeRepository,
  DocumentRepository,
  type NodeRow,
  storedBlockProblems,
  TransferRunRepository,
} from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const CARD = 'c4a9d1f0-0456-4000-8000-000000000001'
const CARD_SETTINGS = 'c4a9d1f0-0456-4000-8000-000000000002'
const QUOTE = 'c4a9d1f0-0456-4000-8000-000000000003'
const COLUMNS = 'c4a9d1f0-0456-4000-8000-000000000004'
const CAPTION = 'c4a9d1f0-0456-4000-8000-000000000005'

const BLOCKS = '../../components/content-types'

const files: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/card.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const card = blockType({
  key: '${CARD}',
  name: 'Card',
  properties: {
    title: {
      type: textstring,
      name: 'Title',
      mandatory: true,
      mandatoryMessage: 'A card needs a title',
    },
    code: { type: textstring, name: 'Code', regex: '^[A-Z]+$' },
  },
})
`,
  'components/content-types/cardSettings.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const cardSettings = blockType({
  key: '${CARD_SETTINGS}',
  name: 'CardSettings',
  properties: { theme: { type: textstring, name: 'Theme', mandatory: true } },
})
`,
  'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  key: '${QUOTE}',
  name: 'Quote',
  properties: { text: { type: textstring, name: 'Text' } },
})
`,
  'components/content-types/columns.type.ts': `import { blockType } from '@crombolo/crombolo/schema'

export const columns = blockType({ key: '${COLUMNS}', name: 'Columns' })
`,
  'components/content-types/caption.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const caption = blockType({
  key: '${CAPTION}',
  name: 'Caption',
  variesByCulture: true,
  properties: {
    caption: { type: textstring, name: 'Caption', mandatory: true, variesByCulture: true },
  },
})
`,
  'components/data-types/cards.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { card } from '${BLOCKS}/card.type.ts'
import { cardSettings } from '${BLOCKS}/cardSettings.type.ts'

export const cards = dataType({
  name: 'Cards',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: { validationLimit: { min: 1, max: 2 } },
  blocks: [{ element: card, settings: cardSettings }],
})
`,
  'components/data-types/layout.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { columns } from '${BLOCKS}/columns.type.ts'
import { quote } from '${BLOCKS}/quote.type.ts'

export const layout = dataType({
  name: 'Layout',
  editor: 'Umbraco.BlockGrid',
  editorUi: 'Umb.PropertyEditorUi.BlockGrid',
  config: { gridColumns: 12 },
  blocks: [
    {
      element: columns,
      areas: [{ alias: 'left', columnSpan: 6, rowSpan: 1, max: 1, allow: [quote] }],
    },
    { element: quote, allowAtRoot: false },
  ],
})
`,
  'components/data-types/captions.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { caption } from '${BLOCKS}/caption.type.ts'

export const captions = dataType({
  name: 'Captions',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: caption }],
})
`,
  'components/data-types/body.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { quote } from '${BLOCKS}/quote.type.ts'

export const body = dataType({
  name: 'Body',
  editor: 'Umbraco.RichText',
  editorUi: 'Umb.PropertyEditorUi.Tiptap',
  blocks: [{ element: quote }],
})
`,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { body } from '../../components/data-types/body.type.ts'
import { captions } from '../../components/data-types/captions.type.ts'
import { cards } from '../../components/data-types/cards.type.ts'
import { layout } from '../../components/data-types/layout.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    cards: { type: cards, name: 'Cards' },
    layout: { type: layout, name: 'Layout' },
    captions: { type: captions, name: 'Captions' },
    body: { type: body, name: 'Body' },
  },
})
`,
  'components/content-types/contentPage.tsx': `export default function Page({ model }) {
  return (
    <main>
      <ul>{(model.value('cards') ?? []).map((c) => <li class="card">{c.content.text('title')}</li>)}</ul>
      <ol>{(model.value('captions') ?? []).map((c) => <li class="caption">{c.content.text('caption')}</li>)}</ol>
      <div class="body">{model.html('body')}</div>
      <div class="quotes">{(model.value('body')?.blocks ?? []).map((b) => <q>{b.content.text('text')}</q>)}</div>
    </main>
  )
}
`,
}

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

const value = (alias: string, v: unknown, culture: string | null = null) => ({
  alias,
  culture,
  segment: null,
  value: v,
})

type Data = { key: string; contentTypeKey: string; values: ReturnType<typeof value>[] }

const data = (contentTypeKey: string, values: Record<string, unknown>): Data => ({
  key: crypto.randomUUID(),
  contentTypeKey,
  values: Object.entries(values).map(([alias, v]) => ({
    ...value(alias, v),
    editorAlias: 'Umbraco.TextBox',
  })),
})

const list = (contents: Data[], settings: Array<Data | undefined> = []) => ({
  layout: {
    'Umbraco.BlockList': contents.map((c, i) => ({
      contentKey: c.key,
      settingsKey: settings[i]?.key ?? null,
    })),
  },
  contentData: contents,
  settingsData: settings.filter((s): s is Data => s !== undefined),
  expose: contents.map((c) => ({ contentKey: c.key, culture: null, segment: null })),
})

const card = (title?: string, extra: Record<string, unknown> = {}) =>
  data(CARD, { ...(title === undefined ? {} : { title }), ...extra })
const theme = (t?: string) => data(CARD_SETTINGS, t === undefined ? {} : { theme: t })

const inner = (path: string, alias: string, culture: string | null = null) =>
  `${path}.values[?(@.alias == '${alias}' && @.culture == ${culture === null ? 'null' : `'${culture}'`} && @.segment == null)].value`

async function site(extraLanguage = false) {
  while (open.length > 0) await open.pop()?.db.close()
  const root = mkdtempSync(join(process.cwd(), 'output', 'block-editors-'))
  dirs.push(root)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true },
    },
  })
  open.push(h)
  if (extraLanguage)
    expect(
      (
        await h.post(`${V1}/language`, {
          isoCode: 'da-DK',
          name: 'Danish',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const cultures = extraLanguage ? ['en-US', 'da-DK'] : ['en-US']
  const body = (values: unknown[], name = 'Home') => ({
    documentType: { id: typeKey },
    parent: null,
    values,
    variants: cultures.map((culture) => ({ culture, segment: null, name: `${name} ${culture}` })),
  })
  const create = async (values: unknown[], name = 'Home') => {
    const response = await h.post(`${V1}/document`, body(values, name))
    if (response.status !== 201)
      throw new Error(`create ${response.status}: ${await response.text()}`)
    return response.headers.get('umb-generated-resource') as string
  }
  const problem = async (response: Response) => {
    expect(response.status).toBe(400)
    return ((await response.json()) as { errors: Record<string, string[]> }).errors
  }
  const publish = (key: string) =>
    h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
  return { h, body, create, problem, publish, typeKey }
}

describe(`the block editors refuse what Umbraco's refuse (${dialectUnderTest})`, () => {
  test('too few and too many blocks, on validate and save, in Umbraco’s words', async () => {
    const { h, body, create, problem } = await site()
    const three = list([card('A'), card('B'), card('C')], [theme('x'), theme('x'), theme('x')])
    expect(
      await problem(await h.post(`${V1}/document/validate`, body([value('cards', three)]))),
    ).toEqual({
      '$.values[0].value': ['Maximum 2 entries, 1 too many.'],
    })
    expect(await problem(await h.post(`${V1}/document`, body([value('cards', three)])))).toEqual({
      '$.values[0].value': ['Maximum 2 entries, 1 too many.'],
    })
    const key = await create([value('cards', list([card('A')], [theme('x')]))])
    const dataTypes = new DataTypeRepository(h.server.db)
    const cards = await dataTypes.byAlias('cards')
    if (!cards) throw new Error('no cards data type')
    await dataTypes.save({
      ...cards,
      values: [
        ...cards.values.filter((v) => v.alias !== 'validationLimit'),
        { alias: 'validationLimit', value: { min: 2, max: 2 } },
      ],
    })
    const one = list([card('B')], [theme('x')])
    const tooFew = { '$.values[0].value': ['Minimum 2 entries, requires 1 more.'] }
    expect(
      await problem(await h.put(`${V1}/document/${key}`, body([value('cards', one)]))),
    ).toEqual(tooFew)
    const validate = (blocks: unknown) =>
      h.put(`${V1.replace(/v1$/, 'v1.1')}/document/${key}/validate`, {
        ...body([value('cards', blocks)]),
        cultures: null,
      })
    expect(await problem(await validate(one))).toEqual(tooFew)
    // A minimum counts once something is added, as Umbraco 19 has it (story 630).
    expect((await validate(list([]))).status).toBe(200)
    // Nothing was saved by the refusals.
    const doc = await h.json<{
      values: Array<{ alias: string; value: { contentData: unknown[] } }>
    }>(`${V1}/document/${key}`)
    expect(doc.values.find((v) => v.alias === 'cards')?.value.contentData).toHaveLength(1)
  })

  test('a mandatory field and a pattern inside a block, in content and settings, at Umbraco’s paths', async () => {
    const { h, body, problem } = await site()
    const cards = list([card('Fine'), card(undefined, { code: 'lower' })], [theme('x'), theme()])
    const errors = await problem(
      await h.post(`${V1}/document/validate`, body([value('cards', cards)])),
    )
    expect(errors).toEqual({
      [inner('$.values[0].value.contentData[1]', 'title')]: ['A card needs a title'],
      [inner('$.values[0].value.contentData[1]', 'code')]: [
        'Value is invalid, it does not match the correct pattern',
      ],
      [inner('$.values[0].value.settingsData[1]', 'theme')]: ['Value cannot be empty'],
    })
    // A field left empty at the top level stays a publish rule; inside a block, a save is refused too.
    expect(await problem(await h.post(`${V1}/document`, body([value('cards', cards)])))).toEqual(
      errors,
    )
  })

  test('a block type the property does not offer, and a grid area’s allowance, are refused', async () => {
    const { h, body, problem } = await site()
    const quote = data(QUOTE, { text: 'Quoted' })
    expect(
      await problem(await h.post(`${V1}/document/validate`, body([value('cards', list([quote]))]))),
    ).toEqual({ '$.values[0].value.contentData[0]': ['Quote is not allowed at this spot.'] })

    const columns = data(COLUMNS, {})
    const layout = await new DataTypeRepository(h.server.db).byAlias('layout')
    const blocks = layout?.values.find((v) => v.alias === 'blocks')?.value as Array<{
      areas?: Array<{ key: string }>
    }>
    const left = blocks[0]?.areas?.[0]?.key as string
    const grid = (inArea: Data[], atRoot: Data[] = []) => ({
      layout: {
        'Umbraco.BlockGrid': [
          {
            contentKey: columns.key,
            columnSpan: 12,
            rowSpan: 1,
            areas: [
              {
                key: left,
                items: inArea.map((b) => ({ contentKey: b.key, columnSpan: 6, rowSpan: 1 })),
              },
            ],
          },
          ...atRoot.map((b) => ({ contentKey: b.key, columnSpan: 12, rowSpan: 1, areas: [] })),
        ],
      },
      contentData: [columns, ...inArea, ...atRoot],
      settingsData: [],
    })
    const valid = [value('cards', list([card('A')], [theme('x')]))]
    expect(
      (await h.post(`${V1}/document/validate`, body([...valid, value('layout', grid([quote]))])))
        .status,
    ).toBe(200)
    expect(
      await problem(
        await h.post(
          `${V1}/document/validate`,
          body([...valid, value('layout', grid([quote, data(QUOTE, { text: 'Two' })]))]),
        ),
      ),
    ).toEqual({
      '$.values[1].value.contentData[0]': [
        'The content amount requirements are not met for one or more areas.',
      ],
    })
    expect(
      await problem(
        await h.post(
          `${V1}/document/validate`,
          body([...valid, value('layout', grid([], [quote]))]),
        ),
      ),
    ).toEqual({ '$.values[1].value.contentData[1]': ['Quote is not allowed at this spot.'] })
  })

  test('stored content keeps rendering and stays published; its next save is refused, and it is listed ahead', async () => {
    const { h, body, create, publish, problem } = await site()
    const two = list([card('One'), card('Two')], [theme('x'), theme('x')])
    const key = await create([value('cards', two)])
    expect((await publish(key)).status).toBe(200)
    expect(await storedBlockProblems(h.server.db)).toEqual([])

    // The rules tighten under it, as an upgrade's do: one card at most.
    const dataTypes = new DataTypeRepository(h.server.db)
    const cards = await dataTypes.byAlias('cards')
    if (!cards) throw new Error('no cards data type')
    await dataTypes.save({
      ...cards,
      values: [
        ...cards.values.filter((v) => v.alias !== 'validationLimit'),
        { alias: 'validationLimit', value: { min: 1, max: 1 } },
      ],
    })

    const page = await h.server.fetch(new Request('http://localhost/'))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<li class="card">Two</li>')

    const listed = await storedBlockProblems(h.server.db)
    expect(listed).toEqual([
      {
        kind: 'document',
        key,
        name: expect.any(String),
        errors: [
          {
            alias: 'cards',
            culture: null,
            segment: null,
            messages: ['Maximum 1 entries, 1 too many.'],
          },
        ],
      },
    ])
    const health = JSON.stringify(
      await (await h.post(`${V1}/health-check-group/Content/check`, {})).json(),
    )
    expect(health).toContain('hold blocks their next save would refuse')
    expect(health).toContain(
      `at $.values[?(@.alias == 'cards' && @.culture == null && @.segment == null)].value: Maximum 1 entries, 1 too many.`,
    )

    expect(
      await problem(await h.put(`${V1}/document/${key}`, body([value('cards', two)]))),
    ).toEqual({
      '$.values[0].value': ['Maximum 1 entries, 1 too many.'],
    })
    const fixed = list([card('One')], [theme('x')])
    expect((await h.put(`${V1}/document/${key}`, body([value('cards', fixed)]))).status).toBe(200)
    expect(await storedBlockProblems(h.server.db)).toEqual([])

    // Story 599: the version with two cards is restored still, and what is wrong is said first.
    const docs = new DocumentRepository(h.server.db, { nodeState: h.server.schema.nodeState })
    const then = (await docs.history(key))?.versions[0]?.id as string
    expect((await docs.rollbackPlan(then))?.refused).toEqual([
      {
        alias: 'cards',
        name: expect.any(String),
        culture: null,
        problems: ['Maximum 1 entries, 1 too many.'],
      },
    ])
  })

  test('an import is held to the same rules before anything is written, naming page, property and path', async () => {
    const source = await site()
    const key = await source.create([value('cards', list([card('One')], [theme('x')]))], 'Imported')
    const node = (await new DocumentRepository(source.h.server.db).nodes.byKey(key)) as NodeRow
    const { set } = await exportBundle(source.h.server.db, {
      roots: [node],
      asGiven: [key],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    const broken: ContentSet = {
      ...set,
      nodes: set.nodes.map((n) => ({
        ...n,
        values: n.values.map((v) =>
          v.property === 'cards'
            ? { ...v, value: list([card('A'), card(undefined)], [theme('x'), theme('x')]) }
            : v,
        ),
      })),
    }
    const target = await site()
    const result = await importBundle(target.h.server.db, broken, { nodeId: 'target' })
    expect(result.runId).toBeUndefined()
    const refused = result.check.outstanding.filter((f) => f.code === 'invalid-blocks')
    expect(refused).toHaveLength(1)
    expect(refused[0]).toMatchObject({ kind: 'blocking', subjectKey: key, propertyAlias: 'cards' })
    expect(refused[0]?.message).toContain('"Imported en-US"')
    expect(refused[0]?.message).toContain(
      inner(
        "$.values[?(@.alias == 'cards' && @.culture == null && @.segment == null)].value.contentData[1]",
        'title',
      ),
    )
    expect(refused[0]?.message).toContain('A card needs a title')
    // Nothing was applied.
    expect(await new DocumentRepository(target.h.server.db).nodes.byKey(key)).toBeUndefined()

    // Story 982: blocks of one environment's own are held to them too, and named as its.
    const forOne: ContentSet = {
      ...set,
      nodes: set.nodes.map((n, at) => ({
        ...n,
        values: n.values.flatMap((v) =>
          v.property === 'cards'
            ? [
                v,
                ...(broken.nodes[at]?.values ?? [])
                  .filter((b) => b.property === 'cards')
                  .map((b) => ({ ...b, environment: 'production' })),
              ]
            : [v],
        ),
      })),
    }
    const checked = await importBundle(target.h.server.db, forOne, { nodeId: 'target' })
    expect(checked.runId).toBeUndefined()
    expect(
      checked.check.outstanding
        .filter((f) => f.code === 'invalid-blocks')
        .map((f) => f.propertyAlias),
    ).toEqual(['cards@production'])
    expect(await new TransferRunRepository(target.h.server.db).recent()).toEqual([])
  })
})

describe(`a block that varies by culture (${dialectUnderTest})`, () => {
  test('saves, publishes, reads and renders per culture, as Umbraco 13+', async () => {
    const { h, create, publish, body, problem } = await site(true)
    const both = {
      key: crypto.randomUUID(),
      contentTypeKey: CAPTION,
      values: [
        { ...value('caption', 'Hello', 'en-US'), editorAlias: 'Umbraco.TextBox' },
        { ...value('caption', 'Hej', 'da-DK'), editorAlias: 'Umbraco.TextBox' },
      ],
    }
    const english = {
      key: crypto.randomUUID(),
      contentTypeKey: CAPTION,
      values: [{ ...value('caption', 'Only in English', 'en-US'), editorAlias: 'Umbraco.TextBox' }],
    }
    const captions = {
      layout: { 'Umbraco.BlockList': [{ contentKey: both.key }, { contentKey: english.key }] },
      contentData: [both, english],
      settingsData: [],
      expose: [
        { contentKey: both.key, culture: 'en-US', segment: null },
        { contentKey: both.key, culture: 'da-DK', segment: null },
        { contentKey: english.key, culture: 'en-US', segment: null },
      ],
    }
    const cards = value('cards', list([card('Card')], [theme('x')]))

    // A culture it is exposed in must have its mandatory value; one it is not, need not.
    const missingDanish = {
      ...captions,
      contentData: [{ ...both, values: [both.values[0]] }, english],
    }
    expect(
      await problem(
        await h.post(`${V1}/document/validate`, body([cards, value('captions', missingDanish)])),
      ),
    ).toEqual({
      [inner('$.values[1].value.contentData[0]', 'caption', 'da-DK')]: ['Value cannot be empty'],
    })

    const key = await create([cards, value('captions', captions)])
    expect((await publish(key)).status).toBe(200)
    expect(
      (
        await h.put(`${V1}/document/${key}/domains`, {
          defaultIsoCode: null,
          domains: [
            { domainName: 'en.example.com', isoCode: 'en-US' },
            { domainName: 'da.example.com', isoCode: 'da-DK' },
          ],
        })
      ).status,
    ).toBe(200)

    // Read back as saved, every culture's values in the one invariant property.
    const saved = await h.json<{ values: Array<{ alias: string; value: typeof captions }> }>(
      `${V1}/document/${key}`,
    )
    // It is answered in the editor's order: by culture, then block.
    const shown = (expose: typeof captions.expose) =>
      expose.map((e) => `${e.culture} ${e.contentKey}`)
    expect(
      shown(
        saved.values.find((v) => v.alias === 'captions')?.value.expose as typeof captions.expose,
      ),
    ).toEqual(shown(captions.expose).sort())

    const render = async (host: string) =>
      [
        ...(await (await h.server.fetch(new Request(`http://${host}/`))).text()).matchAll(
          /<li class="caption">([^<]*)<\/li>/g,
        ),
      ].map((m) => m[1])
    expect(await render('en.example.com')).toEqual(['Hello', 'Only in English'])
    expect(await render('da.example.com')).toEqual(['Hej'])

    const delivered = async (culture: string) => {
      const response = await h.server.fetch(
        new Request(`http://localhost/umbraco/delivery/api/v2/content/item/${key}`, {
          headers: { 'Accept-Language': culture },
        }),
      )
      expect(response.status).toBe(200)
      const json = (await response.json()) as {
        properties: { captions: { items: Array<{ content: { properties: { caption: string } } }> } }
      }
      return json.properties.captions.items.map((i) => i.content.properties.caption)
    }
    expect(await delivered('en-US')).toEqual(['Hello', 'Only in English'])
    expect(await delivered('da-DK')).toEqual(['Hej'])
  })
})

describe(`blocks stored without where they show (${dialectUnderTest}, story 597)`, () => {
  type Blocks = ReturnType<typeof list>
  const cardTitles = (html: string) =>
    [...html.matchAll(/<li class="card">([^<]*)<\/li>/g)].map((m) => m[1])
  const home = async (h: Harness) =>
    cardTitles(await (await h.server.fetch(new Request('http://localhost/'))).text())
  const unsaid = () => {
    const { expose: _, ...rest } = list([card('One'), card('Two')], [theme('x'), theme('y')])
    return rest
  }
  const stored = async (h: Harness, key: string) =>
    (
      await h.json<{ values: Array<{ alias: string; value: Blocks }> }>(`${V1}/document/${key}`)
    ).values.find((v) => v.alias === 'cards')?.value as Blocks

  test('the editor is told they show everywhere, so an edit saved keeps them on the page', async () => {
    const { h, create, publish, body } = await site()
    const key = await create([value('cards', unsaid())])
    expect((await publish(key)).status).toBe(200)
    expect(await home(h)).toEqual(['One', 'Two'])

    const cards = await stored(h, key)
    expect(cards.expose).toEqual(
      cards.contentData
        .map((c) => c.key)
        .sort()
        .map((contentKey) => ({ contentKey, culture: null, segment: null })),
    )
    ;(cards.contentData[0] as Data).values[0] = {
      ...(cards.contentData[0] as Data).values[0],
      value: 'Edited',
    } as Data['values'][number]
    expect((await h.put(`${V1}/document/${key}`, body([value('cards', cards)]))).status).toBe(200)
    expect((await publish(key)).status).toBe(200)
    expect(await home(h)).toEqual(['Edited', 'Two'])
  })

  test('saved again as the editor was given them, they are no change', async () => {
    const { h, create, body } = await site()
    const key = await create([value('cards', unsaid())])
    const rows = () =>
      h.server.db.q
        .selectFrom('property_value')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirstOrThrow()
    const before = await rows()
    const saved = await h.put(`${V1}/document/${key}`, body([value('cards', await stored(h, key))]))
    expect(saved.status).toBe(200)
    expect(await rows()).toEqual(before)
  })

  test('a page an editor had already blanked shows them again', async () => {
    const { h, create, publish } = await site()
    const key = await create([value('cards', { ...unsaid(), expose: [] })])
    expect((await publish(key)).status).toBe(200)
    expect(await home(h)).toEqual(['One', 'Two'])
    expect((await stored(h, key)).expose).toHaveLength(2)
  })
})

describe(`rich text’s blocks (${dialectUnderTest})`, () => {
  test('are delivered and rendered with the page, as Umbraco delivers them', async () => {
    const { h, create, publish } = await site()
    const quote = data(QUOTE, { text: 'Quoted' })
    const key = await create([
      value('cards', list([card('Card')], [theme('x')])),
      value('body', {
        markup: `<p>Before</p><umb-rte-block data-content-key="${quote.key}"></umb-rte-block>`,
        blocks: {
          layout: { 'Umbraco.RichText': [{ contentKey: quote.key }] },
          contentData: [quote],
          settingsData: [],
          expose: [{ contentKey: quote.key, culture: null, segment: null }],
        },
      }),
    ])
    expect((await publish(key)).status).toBe(200)
    const delivered = (await (
      await h.server.fetch(
        new Request(`http://localhost/umbraco/delivery/api/v2/content/item/${key}`),
      )
    ).json()) as {
      properties: {
        body: { blocks: Array<{ content: { id: string; properties: { text: string } } }> }
      }
    }
    expect(
      delivered.properties.body.blocks.map((b) => [b.content.id, b.content.properties.text]),
    ).toEqual([[quote.key, 'Quoted']])
    const html = await (await h.server.fetch(new Request('http://localhost/'))).text()
    expect(html).toContain('<div class="quotes"><q>Quoted</q></div>')
    expect(html).toContain('<p>Before</p>')
  })
})
