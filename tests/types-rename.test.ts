/**
 * Story 250: renames that keep their content. The renames in `rename.ts` on
 * their own, then `types rename` and
 * `types property rename` through the CLI on a SQLite site with a page, a
 * block and a view: refused while anything names the old alias, and with
 * --everywhere renamed in all of them, the values kept.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import {
  propertyKeyFor,
  renameDataType,
  renameProperty,
  renameType,
  type SchemaContentType,
  type SchemaSet,
  typeKeyFor,
} from '@crombolo/schema'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE_TYPE = 'components/content-types/contentPage.type.ts'

const prop = (alias: string, type = 'textstring') => ({
  alias,
  name: alias,
  type,
  mandatory: false,
  variesByCulture: false,
  variesBySegment: false,
  labelOnTop: false,
})
const type = (alias: string, more: Partial<SchemaContentType> = {}): SchemaContentType => ({
  alias,
  name: alias,
  icon: 'icon-document',
  allowAtRoot: false,
  isElement: false,
  allowInLibrary: false,
  variesByCulture: false,
  variesBySegment: false,
  compositions: [],
  allowChildren: [],
  cleanup: { prevent: false },
  properties: [],
  tabs: [],
  ...more,
})
const set = (): SchemaSet => ({
  version: '1.0.0',
  languages: [],
  contentTypes: [
    type('quote', { isElement: true, properties: [prop('text')] }),
    type('page', {
      allowChildren: ['page', 'quote'],
      properties: [prop('title'), prop('blocks', 'pageBlocks')],
    }),
  ],
  dataTypes: [
    {
      alias: 'pageBlocks',
      name: 'Page blocks',
      editor: 'Umbraco.BlockList',
      config: {},
      blocks: [{ element: 'quote', label: '{= text | truncate:30}' }],
    },
  ],
  workflows: [
    {
      alias: 'review',
      name: 'Review',
      appliesTo: { contentTypes: ['quote'] },
      stages: [],
    } as never,
  ],
})

describe('the renames', () => {
  test('a type keeps its key, and every definition naming it follows', () => {
    const result = renameType(set(), 'document', 'quote', 'pullQuote')
    if (!result.ok) throw new Error(result.reason)
    const renamed = result.set.contentTypes.find((t) => t.alias === 'pullQuote')
    expect(renamed?.key).toBe(typeKeyFor('document', 'quote'))
    expect(result.set.contentTypes.find((t) => t.alias === 'page')?.allowChildren).toEqual([
      'page',
      'pullQuote',
    ])
    expect(result.set.dataTypes[0]?.blocks?.[0]?.element).toBe('pullQuote')
    expect(result.set.workflows?.[0]?.appliesTo.contentTypes).toEqual(['pullQuote'])
    expect(result.references.map((r) => r.how).sort()).toEqual([
      'allowed child',
      'applies to',
      'block',
    ])
  })

  test('refused: no such type, a taken or wrong alias, a type every site has', () => {
    expect(renameType(set(), 'document', 'nothing', 'x')).toMatchObject({ ok: false })
    expect(renameType(set(), 'document', 'quote', 'Page')).toMatchObject({ ok: false })
    expect(renameType(set(), 'document', 'quote', '1st')).toMatchObject({ ok: false })
    for (const taken of ['class', 'package', 'blockType'])
      expect(renameType(set(), 'document', 'quote', taken)).toMatchObject({
        ok: false,
        reason: expect.stringContaining(`"${taken}" can't be an alias`),
      })
  })

  test('a property keeps its key, and a block label naming it follows', () => {
    const result = renameProperty(set(), 'document', 'quote', 'text', 'body')
    if (!result.ok) throw new Error(result.reason)
    const quote = result.set.contentTypes.find((t) => t.alias === 'quote')
    expect(quote?.properties[0]).toMatchObject({
      alias: 'body',
      key: propertyKeyFor(typeKeyFor('document', 'quote'), 'text'),
    })
    expect(quote?.key).toBeUndefined()
    expect(result.set.dataTypes[0]?.blocks?.[0]?.label).toBe('{= body | truncate:30}')
    expect(renameProperty(set(), 'document', 'quote', 'text', 'text')).toMatchObject({ ok: true })
    expect(renameProperty(set(), 'document', 'page', 'title', 'blocks')).toMatchObject({
      ok: false,
    })
  })

  test('a data type keeps its key, and the properties using it follow', () => {
    const result = renameDataType(set(), 'pageBlocks', 'sections')
    if (!result.ok) throw new Error(result.reason)
    expect(result.set.contentTypes[1]?.properties[1]?.type).toBe('sections')
    expect(result.references).toEqual([{ in: 'content type "page"', how: 'property "blocks"' }])
    expect(renameDataType(set(), 'textstring', 'words')).toMatchObject({ ok: false })
  })
})

describe('the commands, on a site with a page, a block and a view', () => {
  let site: string
  const env = () => ({
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(site, 'media'),
    CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
    CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  })
  const cli = (...args: string[]) => {
    const proc = commandLive(args, { cwd: site, env: env() })
    return { code: proc.code, out: proc.out + proc.err }
  }
  const read = (path: string) => readFileSync(join(site, path), 'utf8')
  /** The current values of a property, by its alias, from the site's database. */
  const values = async (alias: string) => {
    const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
    try {
      const rows = await db.q
        .selectFrom('property_value as pv')
        .innerJoin('property_type as pt', 'pt.id', 'pv.property_type_id')
        .select(['pv.varchar_value', 'pv.text_value'])
        .where('pt.alias', '=', alias)
        .where('pv.is_current', '=', db.dialect.boolValue(true))
        .execute()
      return rows.map((r) => r.varchar_value ?? r.text_value)
    } finally {
      await db.close()
    }
  }

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'types-rename-'))
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/quote.type.ts': `import { blockType, textarea } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  properties: { text: { type: textarea, name: 'Text' } },
})
`,
      'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../components/data-types/pageBlocks.type.ts'

export const contentPage = pageType({
  name: 'Content Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    blocks: { type: pageBlocks, name: 'Blocks' },
  },
})
`,
      'components/data-types/pageBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { quote } from '../../components/content-types/quote.type.ts'

export const pageBlocks = dataType({
  name: 'Page blocks',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: quote }],
})
`,
      'components/content-types/contentPage.tsx':
        "export default ({ model }) => <main class={model.contentType.alias === 'contentPage' ? 'page' : ''}>{model.text('title')}</main>\n",
      'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { quote } from '../../components/content-types/quote.type.ts'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: 'Home',
  values: {
    title: 'Welcome',
    blocks: [{ type: quote, values: { text: 'Hello' } }],
  },
})
`,
    })
    expect(cli('types', 'sync').code).toBe(0)
    const applied = cli('site', 'apply')
    expect(applied.code, applied.out).toBe(0)
  }, 120_000)
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('types show says where a type is used in content files and views', () => {
    const shown = JSON.parse(cli('types', 'show', 'contentPage', '-o', 'json').out) as {
      usedInContentFiles: string[]
      usedInViews: string[]
    }
    expect(shown.usedInContentFiles).toEqual(['page /home'])
    expect(shown.usedInViews).toEqual([
      'components/content-types/contentPage.tsx: tests for it, reads title',
    ])
  })

  test('refused while anything names it, listing each, with nothing written', () => {
    const before = read(PAGE_TYPE)
    const refused = cli('types', 'property', 'rename', 'contentPage', 'title', 'headline')
    expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out).toContain('page /home')
    expect(refused.out).toContain('view components/content-types/contentPage.tsx')
    expect(refused.out).toContain('--everywhere')
    expect(read(PAGE_TYPE)).toBe(before)
  })

  test('a property renamed everywhere: definition, content file and view, its values kept', async () => {
    const run = cli(
      'types',
      'property',
      'rename',
      'contentPage',
      'title',
      'headline',
      '--everywhere',
    )
    expect(run.code, run.out).toBe(0)
    expect(run.out).toContain(
      '"title" of content type "contentPage" is renamed "headline", keeping its values',
    )
    expect(read(PAGE_TYPE)).toContain('headline: {')
    expect(read('content/pages/home.ts')).toContain("headline: 'Welcome'")
    expect(read('components/content-types/contentPage.tsx')).toContain("model.text('headline')")
    expect(await values('headline')).toEqual(['Welcome'])
    expect(await values('title')).toEqual([])
  })

  test('a type renamed everywhere: its file follows, its block and its items kept', async () => {
    const run = cli('types', 'rename', 'quote', 'pullQuote', '--everywhere')
    expect(run.code, run.out).toBe(0)
    expect(run.out).toContain('content type "quote" is renamed "pullQuote"')
    expect(existsSync(join(site, 'components/content-types/quote.type.ts'))).toBe(false)
    expect(read('components/content-types/pullQuote.type.ts')).toContain('export const pullQuote')
    expect(read('components/data-types/pageBlocks.type.ts')).toContain('element: pullQuote')
    expect(read('content/pages/home.ts')).toContain('type: pullQuote')
    const page = JSON.parse(cli('types', 'show', 'contentPage', '-o', 'json').out) as {
      items: number
    }
    expect(page.items).toBe(1)
    expect(cli('types', 'show', 'pullQuote', '-o', 'json').code).toBe(0)
  }, 10_000)

  test('a data type renamed: refused while properties use it, then renamed with them', () => {
    const refused = cli('types', 'rename', 'pageBlocks', 'sections')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out).toContain('property "blocks"')
    const run = cli('types', 'rename', 'pageBlocks', 'sections', '--everywhere')
    expect(run.code, run.out).toBe(0)
    expect(read(PAGE_TYPE)).toContain('type: sections')
    expect(read('components/data-types/sections.type.ts')).toContain('export const sections')
  })

  test('a dry run writes nothing, and no output names a definition file', () => {
    const before = read(PAGE_TYPE)
    const dry = cli('types', 'rename', 'contentPage', 'landing', '--everywhere', '--dry-run')
    expect(dry.code, dry.out).toBe(0)
    expect(dry.out).toContain('Nothing was changed (--dry-run)')
    expect(read(PAGE_TYPE)).toBe(before)
    expect(read('components/content-types/contentPage.tsx')).toContain("=== 'contentPage'")
    expect(dry.out).not.toMatch(/\.type\.ts|schema\//i)
  })
})
