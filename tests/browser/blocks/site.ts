/**
 * The browser site's block editors (story 456): a Block List with settings and limits,
 * one edited inline, a Block Grid with areas, a Single Block, rich text with blocks,
 * and a page that varies by culture holding a block that does too. `serve.ts` writes
 * them into the throwaway site; the journeys under `blocks/` drive them.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const BLOCK_KEYS = {
  card: 'b10c4560-0456-4000-8000-000000000001',
  cardSettings: 'b10c4560-0456-4000-8000-000000000002',
  note: 'b10c4560-0456-4000-8000-000000000003',
  columns: 'b10c4560-0456-4000-8000-000000000004',
  quote: 'b10c4560-0456-4000-8000-000000000005',
  caption: 'b10c4560-0456-4000-8000-000000000006',
  left: 'b10c4560-0456-4000-8000-0000000000a1',
  right: 'b10c4560-0456-4000-8000-0000000000a2',
} as const

/** What the journeys find these by. */
export const BLOCKS_PAGE = 'Blocks page'
export const BLOCKS_VARIANT_PAGE = 'Blocks variant page'
export const CARD_TITLE_MESSAGE = 'A card needs a title'
/** A draft saved before the rules: its second card has no title, which a save now refuses. */
export const STORED_PROBLEM_PAGE = 'Blocks saved before the rules'
/** The page it sits below. */
export const STORED_PROBLEM_HOLDER = 'Blocks kept from before'

const SCHEMA =
  "import { blockType, dataType, pageType, textstring } from '@crombolo/crombolo/schema'"

const element = (alias: string, key: string, name: string, body: string) => [
  `components/content-types/${alias}.type.ts`,
  `${SCHEMA}\n\nexport const ${alias} = blockType({\n  key: '${key}',\n  name: '${name}',\n${body}})\n`,
]

/** A data type whose config names its blocks by key, as the back office stores it. */
const blockData = (alias: string, name: string, editor: string, ui: string, config: object) => [
  `components/data-types/${alias}.type.ts`,
  `${SCHEMA}\n\nexport const ${alias} = dataType({\n  name: '${name}',\n  editor: '${editor}',\n  editorUi: '${ui}',\n  config: ${JSON.stringify(config, null, 2)},\n})\n`,
]

const RICH_TEXT_EXTENSIONS = [
  'Umb.Tiptap.RichTextEssentials',
  'Umb.Tiptap.Block',
  'Umb.Tiptap.Bold',
  'Umb.Tiptap.Italic',
  'Umb.Tiptap.TrailingNode',
]

const dataTypeImport = (alias: string) =>
  `import { ${alias} } from '../../components/data-types/${alias}.type.ts'`

export function writeBlockSite(root: string): void {
  const k = BLOCK_KEYS
  const card = {
    contentElementTypeKey: k.card,
    settingsElementTypeKey: k.cardSettings,
    label: 'Card {=title}',
  }
  const files: string[][] = [
    element(
      'blockCard',
      k.card,
      'Card',
      `  properties: {\n    title: { type: textstring, name: 'Title', mandatory: true, mandatoryMessage: '${CARD_TITLE_MESSAGE}' },\n  },\n`,
    ),
    element(
      'blockCardSettings',
      k.cardSettings,
      'Card settings',
      "  properties: { theme: { type: textstring, name: 'Theme' } },\n",
    ),
    element(
      'blockNote',
      k.note,
      'Note',
      "  properties: { text: { type: textstring, name: 'Text' } },\n",
    ),
    element('blockColumns', k.columns, 'Columns', ''),
    element(
      'blockQuote',
      k.quote,
      'Quote',
      "  properties: { text: { type: textstring, name: 'Text' } },\n",
    ),
    element(
      'blockCaption',
      k.caption,
      'Caption',
      "  variesByCulture: true,\n  properties: { caption: { type: textstring, name: 'Caption', variesByCulture: true } },\n",
    ),
    blockData('blockCards', 'Block cards', 'Umbraco.BlockList', 'Umb.PropertyEditorUi.BlockList', {
      validationLimit: { min: 1, max: 3 },
      blocks: [card],
    }),
    blockData('blockNotes', 'Block notes', 'Umbraco.BlockList', 'Umb.PropertyEditorUi.BlockList', {
      useInlineEditingAsDefault: true,
      blocks: [{ contentElementTypeKey: k.note }, card],
    }),
    blockData(
      'blockLayout',
      'Block layout',
      'Umbraco.BlockGrid',
      'Umb.PropertyEditorUi.BlockGrid',
      {
        gridColumns: 12,
        blocks: [
          {
            contentElementTypeKey: k.columns,
            areaGridColumns: 12,
            allowAtRoot: true,
            allowInAreas: false,
            areas: [
              {
                key: k.left,
                alias: 'left',
                columnSpan: 6,
                rowSpan: 1,
                validationLimit: { max: 1 },
                specifiedAllowance: [{ elementTypeKey: k.quote }],
              },
              { key: k.right, alias: 'right', columnSpan: 6, rowSpan: 1 },
            ],
          },
          {
            contentElementTypeKey: k.card,
            label: 'Card {=title}',
            allowAtRoot: true,
            allowInAreas: true,
            columnSpanOptions: [{ columnSpan: 6 }, { columnSpan: 12 }],
          },
          {
            contentElementTypeKey: k.quote,
            label: 'Quote {=text}',
            allowAtRoot: false,
            allowInAreas: true,
          },
        ],
      },
    ),
    blockData(
      'blockHero',
      'Block hero',
      'Umbraco.SingleBlock',
      'Umb.PropertyEditorUi.BlockSingle',
      {
        blocks: [{ contentElementTypeKey: k.card, label: 'Card {=title}' }],
      },
    ),
    blockData(
      'blockRichText',
      'Block rich text',
      'Umbraco.RichText',
      'Umb.PropertyEditorUi.Tiptap',
      {
        extensions: RICH_TEXT_EXTENSIONS,
        toolbar: [
          [
            ['Umb.Tiptap.Toolbar.Bold', 'Umb.Tiptap.Toolbar.Italic'],
            ['Umb.Tiptap.Toolbar.BlockPicker'],
          ],
        ],
        blocks: [{ contentElementTypeKey: k.quote, label: 'Quote {=text}' }],
      },
    ),
    blockData(
      'blockCaptions',
      'Block captions',
      'Umbraco.BlockList',
      'Umb.PropertyEditorUi.BlockList',
      {
        blocks: [{ contentElementTypeKey: k.caption, label: 'Caption {=caption}' }],
      },
    ),
    [
      'components/content-types/blocksPage.type.ts',
      `${SCHEMA}
${['blockCards', 'blockNotes', 'blockLayout', 'blockHero', 'blockRichText'].map(dataTypeImport).join('\n')}

export const blocksPage = pageType({
  name: '${BLOCKS_PAGE}',
  allowAtRoot: true,
  groups: [
    {
      name: 'Blocks',
      properties: {
        cards: { type: blockCards, name: 'Cards' },
        notes: { type: blockNotes, name: 'Notes' },
        layout: { type: blockLayout, name: 'Layout' },
        hero: { type: blockHero, name: 'Hero' },
        body: { type: blockRichText, name: 'Body' },
      },
    },
  ],
})
`,
    ],
    [
      'components/content-types/blocksHolder.type.ts',
      `${SCHEMA}
import { blocksPage } from './blocksPage.type.ts'

export const blocksHolder = pageType({
  name: 'Blocks holder',
  allowAtRoot: true,
  get allowChildren() {
    return [blocksPage]
  },
})
`,
    ],
    [
      'components/content-types/blocksVariantPage.type.ts',
      `${SCHEMA}
${dataTypeImport('blockCaptions')}

export const blocksVariantPage = pageType({
  name: '${BLOCKS_VARIANT_PAGE}',
  allowAtRoot: true,
  variesByCulture: true,
  groups: [{ name: 'Blocks', properties: { captions: { type: blockCaptions, name: 'Captions' } } }],
})
`,
    ],
    [
      'components/content-types/blocksPage.tsx',
      `const Card = ({ content }) => <li class="card">{content.text('title')}</li>
const Note = ({ content }) => <li class="note">{content.text('text')}</li>
const Quote = ({ content }) => <q class="quote">{content.text('text')}</q>
const Columns = () => <span class="columns" />

export default async function BlocksPage({ model }) {
  const hero = model.value('hero')
  const body = await model.value('body')
  return (
    <main>
      <ul class="cards">{(model.value('cards') ?? []).map((item) => <Card content={item.content} />)}</ul>
      <ul class="notes">{(model.value('notes') ?? []).map((item) => item.content.contentType.alias === 'blockNote' ? <Note content={item.content} /> : <Card content={item.content} />)}</ul>
      <div class="hero">{hero ? hero.content.text('title') : ''}</div>
      <div class="body">{(body?.blocks ?? []).map((item) => <Quote content={item.content} />)}</div>
      <div class="layout">{(model.value('layout') ?? []).flatMap((item) => [item.content.contentType.alias, ...item.areas.flatMap((area) => area.items.map((inner) => area.alias + ':' + (inner.content.text('text') || inner.content.text('title'))))]).join(' ')}</div>
    </main>
  )
}
`,
    ],
    [
      'components/content-types/blocksVariantPage.tsx',
      `export default function BlocksVariantPage({ model }) {
  return <main><ol>{(model.value('captions') ?? []).map((item) => <li class="caption">{item.content.text('caption')}</li>)}</ol></main>
}
`,
    ],
  ]
  for (const [path, body] of files) {
    const file = join(root, path as string)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body as string)
  }
}
