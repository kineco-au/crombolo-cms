/**
 * Story 161: data types name types by alias, in their config and as
 * `[[data-type.block]]` tables. Sync resolves the aliases to the keys each
 * editor reads, `types check` refuses one that names nothing, and export writes
 * aliases and tables back.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  seedContent,
  seedIdentity,
} from '@crombolo/data'
import {
  aliasConfig,
  compileBlocks,
  decompileBlocks,
  exportSchemaSet,
  loadSchemaDirectory,
  resolveConfig,
  syncSchema,
  typeKeyFor,
  validateSchemaSet,
} from '@crombolo/schema'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function prepared(): Promise<Db> {
  const db = await migratedDb()
  open.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  return db
}

/** A site's schema folder, with `files` written under the site by path. */
function schemaDir(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-references-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files })
  return join(root, 'schema')
}

const ELEMENT = (
  alias: string,
) => `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = blockType({
  name: '${alias}',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

/** A data type file naming `imports` from the blocks folder. */
const DATA_TYPE = (alias: string, body: string, imports: string[] = []) =>
  `import { dataType } from '@crombolo/crombolo/schema'
${imports.map((name) => `import { ${name} } from '../../components/content-types/${name}.type.ts'\n`).join('')}
export const ${alias} = dataType(${body})
`

const key = (alias: string) => typeKeyFor('document', alias)

const lookup = (alias: string) =>
  ['feature', 'quote', 'contentPage'].includes(alias) ? key(alias) : undefined

describe('aliases in config', () => {
  test('every editor that names types resolves an alias to the key it reads', () => {
    expect(
      resolveConfig('Umbraco.ElementPicker', { allowedContentTypes: ['feature', 'quote'] }, lookup)
        .config,
    ).toEqual({ allowedContentTypes: `${key('feature')},${key('quote')}` })
    // A key is a key already, and passes through; a comma string reads as a list.
    const legacy = '2e4e319f-2627-43da-8200-27d6197aced7'
    expect(
      resolveConfig('Umbraco.ElementPicker', { allowedContentTypes: `feature, ${legacy}` }, lookup)
        .config,
    ).toEqual({ allowedContentTypes: `${key('feature')},${legacy}` })
    expect(
      resolveConfig('Umbraco.MediaPicker3', { filter: ['Image'] }, (a, kind) =>
        kind === 'media' && a === 'Image' ? 'image-key' : undefined,
      ).config,
    ).toEqual({ filter: 'image-key' })
    expect(
      resolveConfig(
        'Umbraco.MultiNodeTreePicker',
        { startNode: { type: 'content' }, filter: ['contentPage'] },
        (a, kind) => (kind === 'document' ? lookup(a) : undefined),
      ).config.filter,
    ).toBe(key('contentPage'))
    expect(
      resolveConfig(
        'Umbraco.BlockGrid',
        {
          blocks: [
            {
              contentElementTypeKey: 'feature',
              areas: [{ alias: 'main', specifiedAllowance: [{ elementTypeKey: 'quote' }] }],
            },
          ],
        },
        lookup,
      ).config,
    ).toEqual({
      blocks: [
        {
          contentElementTypeKey: key('feature'),
          areas: [{ alias: 'main', specifiedAllowance: [{ elementTypeKey: key('quote') }] }],
        },
      ],
    })
  })

  test('what it cannot resolve is reported with its path, and export writes keys as aliases', () => {
    const { problems } = resolveConfig(
      'Umbraco.ElementPicker',
      { allowedContentTypes: ['feature', 'nothing'] },
      lookup,
    )
    expect(problems).toEqual([{ path: 'allowedContentTypes', alias: 'nothing', kind: 'element' }])
    const reverse = (k: string) => (k === key('feature') ? 'feature' : undefined)
    expect(
      aliasConfig('Umbraco.ElementPicker', { allowedContentTypes: key('feature') }, reverse),
    ).toEqual({ allowedContentTypes: ['feature'] })
  })

  test('types check names an unknown alias, a non-element, and the wrong kind', () => {
    const dir = schemaDir({
      'components/content-types/feature.type.ts': ELEMENT('feature'),
      'components/content-types/contentPage.type.ts': PAGE,
      'components/data-types/picker.type.ts': DATA_TYPE(
        'picker',
        "{\n  name: 'Picker',\n  editor: 'Umbraco.ElementPicker',\n  config: { allowedContentTypes: ['feature', 'contentPage', 'nothing'] },\n}",
      ),
      'components/data-types/images.type.ts': DATA_TYPE(
        'images',
        "{\n  name: 'Images',\n  editor: 'Umbraco.MediaPicker3',\n  config: { filter: ['contentPage'] },\n}",
      ),
    })
    const loaded = loadSchemaDirectory(dir)
    const problems = validateSchemaSet(loaded.set).map((p) => `${p.file} ${p.path}: ${p.message}`)
    expect(problems).toContain(
      'components/data-types/picker data-type.config.allowedContentTypes: "contentPage" is not an element type',
    )
    expect(problems).toContain(
      'components/data-types/picker data-type.config.allowedContentTypes: unknown element type "nothing"',
    )
    expect(problems).toContain(
      'components/data-types/images data-type.config.filter: unknown media type "contentPage"',
    )
  })
})

describe('block tables', () => {
  const BLOCKS = `{
  name: 'Page blocks',
  editor: 'Umbraco.BlockGrid',
  config: { validationLimit: { min: 1 } },
  blocks: [
    {
      element: feature,
      settings: quote,
      label: '{=heading}',
      size: 'medium',
      group: 'Layout',
      columnSpans: [6, 12],
      areas: [{ alias: 'main', columnSpan: 12, allow: [quote, { group: 'Layout', max: 2 }] }],
    },
    { element: quote, group: 'Layout' },
  ],
}`

  /** The page blocks data type, as a site with its two blocks reads it. */
  const read = (body = BLOCKS) => {
    const loaded = loadSchemaDirectory(
      schemaDir({
        'components/content-types/feature.type.ts': ELEMENT('feature'),
        'components/content-types/quote.type.ts': ELEMENT('quote'),
        'components/data-types/pageBlocks.type.ts': DATA_TYPE('pageBlocks', body, [
          'feature',
          'quote',
        ]),
      }),
    )
    return {
      problems: loaded.problems.map((p) => p.message),
      value: loaded.set.dataTypes.find((d) => d.alias === 'pageBlocks'),
    }
  }

  test('compile into the config the grid reads, groups and areas keyed the same everywhere', () => {
    const parsed = read()
    expect(parsed.problems).toEqual([])
    const dataType = parsed.value
    if (!dataType?.blocks) throw new Error('no blocks parsed')
    const { config, problems } = compileBlocks('dt-key', dataType.blocks, lookup)
    expect(problems).toEqual([])
    const again = compileBlocks('dt-key', dataType.blocks, lookup).config
    expect(again).toEqual(config)
    const groups = config.blockGroups as Array<{ key: string; name: string }>
    expect(groups.map((g) => g.name)).toEqual(['Layout'])
    const blocks = config.blocks as Array<Record<string, unknown>>
    expect(blocks[0]).toMatchObject({
      contentElementTypeKey: key('feature'),
      settingsElementTypeKey: key('quote'),
      label: '{=heading}',
      editorSize: 'medium',
      groupKey: groups[0]?.key,
      columnSpanOptions: [{ columnSpan: 6 }, { columnSpan: 12 }],
      areas: [
        {
          alias: 'main',
          columnSpan: 12,
          specifiedAllowance: [
            { elementTypeKey: key('quote') },
            { groupKey: groups[0]?.key, maxAllowed: 2 },
          ],
        },
      ],
    })
    // And back to tables, the same as written.
    const reverse = (k: string) =>
      ['feature', 'quote'].find((alias) => key(alias) === k.toLowerCase())
    expect(decompileBlocks('dt-key', config, reverse)).toEqual(dataType.blocks)
  })

  test('raw config.blocks beside block tables is refused', () => {
    const both = read(
      BLOCKS.replace(
        '{ validationLimit: { min: 1 } }',
        '{ validationLimit: { min: 1 }, blocks: [] }',
      ),
    )
    expect(both.problems.join('\n')).toContain(
      'give blocks as `blocks` or as `config.blocks`, not both',
    )
  })
})

describe(`syncing aliases (${dialectUnderTest})`, () => {
  test('a data type naming a type this same change adds resolves it, and export writes it back', async () => {
    const db = await prepared()
    const dir = schemaDir({
      'components/content-types/feature.type.ts': ELEMENT('feature'),
      'components/content-types/quote.type.ts': ELEMENT('quote'),
      'components/data-types/picker.type.ts': DATA_TYPE(
        'picker',
        "{\n  name: 'Picker',\n  editor: 'Umbraco.ElementPicker',\n  config: { allowedContentTypes: ['feature'] },\n}",
      ),
      'components/data-types/blocks.type.ts': DATA_TYPE(
        'blocks',
        "{\n  name: 'Blocks',\n  editor: 'Umbraco.BlockList',\n  config: {},\n  blocks: [{ element: quote, label: 'Quote' }],\n}",
        ['quote'],
      ),
    })
    const report = await syncSchema(
      db,
      loadSchemaDirectory(dir),
      { nodeId: 'n', version: '1.0.0', revision: '1' },
      { mode: 'production' },
    )
    expect(report.action).toBe('applied')
    const featureKey = (await new ContentTypeRepository(db).byAlias('feature'))?.key as string
    const picker = await new DataTypeRepository(db).byAlias('picker')
    expect(picker?.values.find((v) => v.alias === 'allowedContentTypes')?.value).toBe(featureKey)
    const blocks = await new DataTypeRepository(db).byAlias('blocks')
    expect(blocks?.values.find((v) => v.alias === 'blocks')?.value).toEqual([
      {
        contentElementTypeKey: (await new ContentTypeRepository(db).byAlias('quote'))?.key,
        label: 'Quote',
      },
    ])

    const exported = await exportSchemaSet(db, '1.0.0')
    const pickerFile = exported.dataTypes.find((d) => d.alias === 'picker')
    expect(pickerFile?.config).toEqual({ allowedContentTypes: ['feature'] })
    const blocksFile = exported.dataTypes.find((d) => d.alias === 'blocks')
    expect(blocksFile?.blocks).toEqual([{ element: 'quote', label: 'Quote' }])
    expect(blocksFile?.config.blocks).toBeUndefined()
  })
})
