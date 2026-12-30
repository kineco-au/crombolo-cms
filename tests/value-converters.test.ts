/**
 * Story 022: structured values as templates receive them — pickers yield the
 * content they point at, link pickers yield resolved links, and block editors
 * yield elements with the same `value()` API as a page.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keyFromReference } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { type BlockGridItem, convertValue, PublishedElement } from '@crombolo/render'
import {
  builtInDefinitions,
  definitionPath,
  generateDeliveryTypes,
  generateTypes,
  loadSchemaDirectory,
  presetDataType,
  printDefinition,
} from '@crombolo/schema'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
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

const FEATURE = '5b1c9c1e-0d4b-4c35-9d0c-6f2a1e2b3c4d'

const files: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/feature.type.ts': `import { blockType, contentPicker, textstring } from '@crombolo/crombolo/schema'

export const feature = blockType({
  key: '${FEATURE}',
  name: 'Feature',
  properties: {
    headline: { type: textstring, name: 'Headline' },
    target: { type: contentPicker, name: 'Target' },
  },
})
`,
  'components/data-types/featureBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { feature } from '../../components/content-types/feature.type.ts'

export const featureBlocks = dataType({
  name: 'Feature blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: feature }],
})
`,
  'components/data-types/featureGrid.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { feature } from '../../components/content-types/feature.type.ts'

export const featureGrid = dataType({
  name: 'Feature grid',
  editor: 'Umbraco.BlockGrid',
  editorUi: 'Umb.PropertyEditorUi.BlockGrid',
  blocks: [{ element: feature, allowAtRoot: true }],
})
`,
  'components/data-types/linkList.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const linkList = dataType({
  name: 'Link list',
  editor: 'Umbraco.MultiUrlPicker',
  editorUi: 'Umb.PropertyEditorUi.MultiUrlPicker',
})
`,
  'components/data-types/relatedPages.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const relatedPages = dataType({
  name: 'Related pages',
  editor: 'Umbraco.MultiNodeTreePicker',
  editorUi: 'Umb.PropertyEditorUi.ContentPicker',
})
`,
  'components/content-types/contentPage.type.ts': `import { contentPicker, pageType } from '@crombolo/crombolo/schema'
import { featureBlocks } from '../../components/data-types/featureBlocks.type.ts'
import { featureGrid } from '../../components/data-types/featureGrid.type.ts'
import { linkList } from '../../components/data-types/linkList.type.ts'
import { relatedPages } from '../../components/data-types/relatedPages.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    pick: { type: contentPicker, name: 'Pick' },
    related: { type: relatedPages, name: 'Related' },
    links: { type: linkList, name: 'Links' },
    blocks: { type: featureBlocks, name: 'Blocks' },
    grid: { type: featureGrid, name: 'Grid' },
  },
})
`,
  'components/content-types/contentPage.tsx': `export default async function Page({ model }) {
  const pick = model.value('pick')
  // Pickers that can name media are read asynchronously (story 197).
  const related = await model.value('related')
  const links = await model.value('links')
  return (
    <main>
      <p class="pick">{pick ? pick.name + ' at ' + pick.url : 'none'}</p>
      <ul class="related">{related.map((p) => <li>{p.name}</li>)}</ul>
      <ul class="links">{links.map((l) => <li><a href={l.url} target={l.target ?? undefined}>{l.name}</a></li>)}</ul>
      {model.value('blocks').map((b) => (
        <section class="block">{b.content.text('headline')} → {b.content.value('target')?.name}</section>
      ))}
      {model.value('grid').map((b) => (
        <div class="cell" data-span={b.columnSpan} data-type={b.content.contentType.alias}>
          {b.content.text('headline')}
          {b.areas.map((a) => a.items.map((n) => <span class="nested">{n.content.text('headline')}</span>))}
        </div>
      ))}
    </main>
  )
}
`,
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'converters-'))
  dirs.push(root)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const create = async (
    name: string,
    values: Record<string, unknown> = {},
    parent: string | null = null,
  ) => {
    const response = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: Object.entries(values).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    })
    if (response.status !== 201)
      throw new Error(`create ${response.status}: ${await response.text()}`)
    const key = response.headers.get('umb-generated-resource') as string
    return key
  }
  const publish = (key: string) => h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
  return { h, create, publish }
}

const block = (
  layoutAlias: string,
  items: Array<{ headline: string; target?: string; columnSpan?: number }>,
) => {
  const content = items.map((item) => ({ key: crypto.randomUUID(), ...item }))
  return {
    layout: {
      [layoutAlias]: content.map((c) => ({
        contentKey: c.key,
        settingsKey: null,
        ...(c.columnSpan ? { columnSpan: c.columnSpan, rowSpan: 1, areas: [] } : {}),
      })),
    },
    contentData: content.map((c) => ({
      key: c.key,
      contentTypeKey: FEATURE,
      values: [
        {
          alias: 'headline',
          value: c.headline,
          editorAlias: 'Umbraco.TextBox',
          culture: null,
          segment: null,
        },
        ...(c.target
          ? [
              {
                alias: 'target',
                value: c.target,
                editorAlias: 'Umbraco.ContentPicker',
                culture: null,
                segment: null,
              },
            ]
          : []),
      ],
    })),
    settingsData: [],
    expose: content.map((c) => ({ contentKey: c.key, culture: null, segment: null })),
  }
}

/** A full-width grid block holding one half-width block in an area. */
const gridWithArea = (outer: string, inner: string) => {
  const value = block('Umbraco.BlockGrid', [
    { headline: outer, columnSpan: 12 },
    { headline: inner, columnSpan: 6 },
  ])
  const [row, cell] = value.layout['Umbraco.BlockGrid'] as Array<Record<string, unknown>>
  return {
    ...value,
    layout: {
      'Umbraco.BlockGrid': [{ ...row, areas: [{ key: crypto.randomUUID(), items: [cell] }] }],
    },
  }
}

describe('value converters', () => {
  test('references parse from udis and bare keys', () => {
    expect(keyFromReference('umb://document/2ef0a1b2c3d44e5f8a9b0c1d2e3f4a5b')).toBe(
      '2ef0a1b2-c3d4-4e5f-8a9b-0c1d2e3f4a5b',
    )
    expect(keyFromReference('2EF0A1B2-C3D4-4E5F-8A9B-0C1D2E3F4A5B')).toBe(
      '2ef0a1b2-c3d4-4e5f-8a9b-0c1d2e3f4a5b',
    )
    expect(keyFromReference('nope')).toBeUndefined()
  })

  test('without a context, pickers resolve to nothing and blocks still read', () => {
    expect(
      convertValue('Umbraco.ContentPicker', 'umb://document/2ef0a1b2c3d44e5f8a9b0c1d2e3f4a5b'),
    ).toBeNull()
    const items = convertValue(
      'Umbraco.BlockList',
      block('Umbraco.BlockList', [{ headline: 'Hi' }]),
    ) as Array<{
      content: PublishedElement
    }>
    expect(items[0]?.content).toBeInstanceOf(PublishedElement)
    expect(items[0]?.content.text('headline')).toBe('Hi')
    // A block has no name of its own, and says so rather than giving an empty one.
    const name: string | null | undefined = items[0]?.content.name
    expect(name).toBeNull()
    expect(convertValue('Umbraco.TextBox', 'plain')).toBe('plain')
  })

  test('a block names its element type when the context knows it', () => {
    const value = gridWithArea('Row', 'Cell')
    const context = {
      content: () => undefined,
      urlOf: () => '',
      contentTypeAlias: (key: string) => (key === FEATURE ? 'feature' : undefined),
    }
    const [row] = convertValue('Umbraco.BlockGrid', value, context) as BlockGridItem[]
    expect(row?.content.contentType).toEqual({ key: FEATURE, alias: 'feature' })
    expect(row?.columnSpan).toBe(12)
    const nested = row?.areas[0]?.items[0]
    expect(nested?.content.text('headline')).toBe('Cell')
    expect(nested?.content.contentType.alias).toBe('feature')
    expect(nested?.columnSpan).toBe(6)

    // Without one, the key is still there to go on
    const [bare] = convertValue('Umbraco.BlockGrid', value) as BlockGridItem[]
    expect(bare?.content.contentType).toEqual({ key: FEATURE, alias: null })
  })

  test('a page renders its pickers, links, block list and block grid', async () => {
    const { h, create, publish } = await site()
    const home = await create('Home')
    const about = await create('About', {}, home)
    const team = await create('Team', {}, home)
    for (const key of [home, about, team]) await publish(key)

    const blog = await create(
      'Blog',
      {
        pick: `umb://document/${about.replaceAll('-', '')}`,
        related: `umb://document/${team.replaceAll('-', '')},umb://document/${crypto.randomUUID().replaceAll('-', '')},umb://document/${about.replaceAll('-', '')}`,
        links: [
          {
            name: 'Our team',
            type: 'document',
            unique: team,
            target: '_blank',
            queryString: '?tab=1',
          },
          { name: 'Umbraco', type: 'external', url: 'https://umbraco.com', target: null },
          { name: 'Gone', type: 'document', unique: crypto.randomUUID() },
          // An external URL is typed by an editor and lands in an href, where
          // escaping does nothing about the scheme.
          { name: 'Hostile', type: 'external', url: 'javascript:alert(1)', target: null },
          { name: 'Mail', type: 'external', url: 'mailto:hello@example.com', target: null },
          { name: 'Relative', type: 'external', url: '/about', target: null },
        ],
        blocks: block('Umbraco.BlockList', [
          { headline: 'First', target: `umb://document/${team.replaceAll('-', '')}` },
          { headline: 'Second' },
        ]),
        grid: gridWithArea('Wide', 'Inside'),
      },
      home,
    )
    await publish(blog)

    const html = await (await h.call('/blog')).text()
    expect(html).toContain('<p class="pick">About at /about</p>')
    // Missing references are dropped; order is kept
    expect(html).toContain('<ul class="related"><li>Team</li><li>About</li></ul>')
    expect(html).toContain('<a href="/team?tab=1" target="_blank">Our team</a>')
    expect(html).toContain('<a href="https://umbraco.com">Umbraco</a>')
    expect(html).not.toContain('Gone')
    // The name still renders; the scheme does not survive to be clicked.
    expect(html).toContain('<a href="">Hostile</a>')
    expect(html).not.toContain('javascript:alert')
    expect(html).toContain('<a href="mailto:hello@example.com">Mail</a>')
    expect(html).toContain('<a href="/about">Relative</a>')
    expect(html).toContain('<section class="block">First → Team</section>')
    expect(html).toContain('<section class="block">Second → </section>')
    // A block knows its element type by alias, and a grid's areas render their own blocks
    expect(html).toContain(
      '<div class="cell" data-span="12" data-type="feature">Wide<span class="nested">Inside</span></div>',
    )

    // The editor gets back exactly what it saved
    const saved = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${blog}`,
    )
    const blocks = saved.values.find((v) => v.alias === 'blocks')?.value as {
      contentData: unknown[]
    }
    expect(blocks.contentData).toHaveLength(2)
  })

  test('`crombolo generate` types pickers, links and block elements', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'converters-gen-'))
    dirs.push(root)
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), content)
    }
    const types = generateTypes(loadSchemaDirectory(join(root, 'schema')).set)
    expect(types).toContain("from '@crombolo/crombolo'")
    expect(types).toContain('"pick"?: PublishedContent | null')
    // Values that can name media are read asynchronously (story 197)
    expect(types).toContain('"related"?: Promise<PublishedContent[]>')
    expect(types).toContain('"links"?: Promise<Link[]>')
    expect(types).toContain(
      '"blocks"?: BlockListValue<BlockItem & { content: TypedElement<Feature>; settings: PublishedElement | null }>',
    )
    expect(types).toContain(
      '"grid"?: BlockListValue<BlockGridItem & { content: TypedElement<Feature> }>',
    )
    // The element type the blocks use is typed too
    expect(types).toContain('export interface Feature {')
    expect(types).toContain('"target"?: PublishedContent | null')
  })

  test('`crombolo generate` types the editors story 357 made presets for', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'converters-presets-'))
    dirs.push(root)
    const presets = {
      notes: 'markdown',
      snippet: 'code',
      contact: 'email',
      tint: 'eye-dropper',
      brand: 'color-picker',
      price: 'decimal',
      rating: 'slider',
      photo: 'image-cropper',
      owner: 'member-picker',
      answer: 'radio-list',
    }
    const places = {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      builtIns: builtInDefinitions(),
      fileOf: () => undefined,
    }
    const written: Record<string, string> = { 'schema/schema.ts': SCHEMA_TS }
    for (const [alias, preset] of Object.entries(presets)) {
      const built = presetDataType(alias, preset)
      if (!built.ok) throw new Error(built.reason)
      const file = definitionPath(places, 'data', alias)
      written[`components/data-types/${alias}.type.ts`] = printDefinition(
        'data',
        built.dataType,
        file,
        places,
      )
    }
    const aliases = Object.keys(presets)
    written['components/content-types/contentPage.type.ts'] =
      `import { pageType } from '@crombolo/crombolo/schema'
${aliases.map((alias) => `import { ${alias} } from '../../components/data-types/${alias}.type.ts'`).join('\n')}

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
${aliases.map((alias) => `    ${alias}: { type: ${alias}, name: '${alias}' },`).join('\n')}
  },
})
`
    writeFiles(root, written)
    const set = loadSchemaDirectory(join(root, 'schema')).set
    const types = generateTypes(set)
    for (const line of [
      '"notes"?: string',
      '"snippet"?: string',
      '"contact"?: string',
      '"tint"?: string',
      '"brand"?: { value: string; label: string } | null',
      '"price"?: number',
      '"rating"?: { from: number; to: number }',
      '"photo"?: ImageCropperValue',
      '"owner"?: string',
      '"answer"?: string',
    ])
      expect(types).toContain(line)
    expect(types).toContain('ImageCropperValue')
    expect(generateDeliveryTypes(set)).toContain('  notes: string | null')
  })
})
