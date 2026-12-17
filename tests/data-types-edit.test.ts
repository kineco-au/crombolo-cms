/**
 * Story 249: data types changed from the command line. `updateDataType` on its
 * own, then `types update`, `types remove` and `types editors` through the CLI on
 * a SQLite site with a page that uses a block list.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type SchemaDataType, updateDataType } from '@crombolo/schema'
import { seedKey } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const text = (): SchemaDataType => ({
  alias: 'shortText',
  name: 'Short text',
  editor: 'Umbraco.TextBox',
  config: { maxChars: 100 },
})
const blocks = (): SchemaDataType => ({
  alias: 'pageBlocks',
  name: 'Page blocks',
  editor: 'Umbraco.BlockList',
  config: {},
  blocks: [{ element: 'quote' }],
})

describe('updateDataType', () => {
  test('stores any setting as given, and takes one away', () => {
    const changed = updateDataType(text(), { set: { inputType: 'email', notAThing: 3 } })
    expect(changed.ok && changed.dataType.config).toEqual({
      maxChars: 100,
      inputType: 'email',
      notAThing: 3,
    })
    const unset = updateDataType(text(), { unset: ['maxChars'] })
    expect(unset.ok && unset.dataType.config).toEqual({})
    expect(updateDataType(text(), { unset: ['nothing'] })).toMatchObject({ ok: false })
  })

  test('a preset flag writes its own setting, and leaves the rest', () => {
    const changed = updateDataType(text(), { options: { maxChars: 40 } })
    expect(changed.ok && changed.dataType.config).toEqual({ maxChars: 40 })
    const wrong = updateDataType(text(), { options: { rows: 4 } })
    expect(wrong).toMatchObject({ ok: false })
    expect(!wrong.ok && wrong.reason).toContain('--rows does not apply to textstring')
  })

  test("a new preset's named settings, found by its editor and UI (story 357)", () => {
    const code: SchemaDataType = {
      alias: 'snippet',
      name: 'Snippet',
      editor: 'Umbraco.Plain.String',
      editorUi: 'Umb.PropertyEditorUi.CodeEditor',
      config: { language: 'javascript', height: 400 },
    }
    const changed = updateDataType(code, { options: { language: 'css' } })
    expect(changed.ok && changed.dataType.config).toEqual({ language: 'css', height: 400 })
    const slider: SchemaDataType = {
      alias: 'rating',
      name: 'Rating',
      editor: 'Umbraco.Slider',
      config: { minVal: 0, maxVal: 100, step: 1 },
    }
    const stepped = updateDataType(slider, { options: { step: 0.5, max: 5, range: true } })
    expect(stepped.ok && [stepped.dataType.editor, stepped.dataType.config]).toEqual([
      'Umbraco.Slider.Range',
      { validationRange: { min: 0, max: 5 }, step: 0.5 },
    ])
    const number: SchemaDataType = { alias: 'n', name: 'N', editor: 'Umbraco.Integer', config: {} }
    expect(updateDataType(number, { options: { step: 0.5 } })).toEqual({
      ok: false,
      reason: '--step takes a whole number for number',
    })
  })

  test('blocks added and removed, only on an editor that has them', () => {
    const added = updateDataType(blocks(), { addBlock: { element: 'feature', label: 'Feature' } })
    expect(added.ok && added.dataType.blocks).toEqual([
      { element: 'quote' },
      { element: 'feature', label: 'Feature' },
    ])
    expect(updateDataType(blocks(), { addBlock: { element: 'quote' } })).toMatchObject({
      ok: false,
    })
    expect(updateDataType(blocks(), { removeBlock: 'nothing' })).toMatchObject({ ok: false })
    expect(updateDataType(text(), { addBlock: { element: 'quote' } })).toMatchObject({ ok: false })
  })

  test('a start node set and taken away', () => {
    const picker: SchemaDataType = {
      alias: 'p',
      name: 'P',
      editor: 'Umbraco.MultiNodeTreePicker',
      config: { startNode: { type: 'content' } },
    }
    const set = updateDataType(picker, { startNode: 'k-1' })
    expect(set.ok && set.dataType.config.startNode).toEqual({ type: 'content', id: 'k-1' })
    const cleared = updateDataType(set.ok ? set.dataType : picker, { startNode: null })
    expect(cleared.ok && cleared.dataType.config.startNode).toEqual({ type: 'content' })
  })
})

describe('the commands, on a site with a page', () => {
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
    const proc = Bun.spawnSync(['bun', BIN, ...args], { cwd: site, env: env(), stdin: 'ignore' })
    return { code: proc.exitCode, out: proc.stdout.toString() + proc.stderr.toString() }
  }
  const file = (name: string) => readFileSync(join(site, 'components', 'data-types', name), 'utf8')

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'data-types-edit-'))
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/quote.type.ts': `import { blockType, textarea } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  properties: { text: { type: textarea, name: 'Text' } },
})
`,
      'components/content-types/feature.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const feature = blockType({
  name: 'Feature',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`,
      'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../components/data-types/pageBlocks.type.ts'
import { pagePicker } from '../../components/data-types/pagePicker.type.ts'
import { shortText } from '../../components/data-types/shortText.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: shortText, name: 'Title' },
    blocks: { type: pageBlocks, name: 'Blocks' },
    related: { type: pagePicker, name: 'Related' },
  },
})
`,
      'components/content-types/contentPage.tsx': 'export default () => <main />\n',
      'components/data-types/shortText.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const shortText = dataType({
  name: 'Short text',
  editor: 'Umbraco.TextBox',
  config: { maxChars: 100 },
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
      'components/data-types/pagePicker.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const pagePicker = dataType({
  name: 'Page picker',
  editor: 'Umbraco.MultiNodeTreePicker',
  config: { startNode: { type: 'content' } },
})
`,
      'components/data-types/rating.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const rating = dataType({
  name: 'Rating',
  editor: 'Umbraco.Slider',
  editorUi: 'Umb.PropertyEditorUi.Slider',
  config: { maxVal: 100, minVal: 0, step: 1 },
})
`,
      'components/data-types/unused.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const unused = dataType({ name: 'Unused', editor: 'Umbraco.TextArea' })
`,
      'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, { name: 'Home', values: { title: 'Welcome' } })
`,
      'content/pages/home/news.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../../components/content-types/contentPage.type.ts'

export default page(contentPage, { name: 'News', values: { title: 'News' } })
`,
    })
    expect(cli('types', 'sync').code).toBe(0)
    const applied = cli('site', 'apply')
    expect(applied.code, applied.out).toBe(0)
  }, 120_000)
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('a named setting, and any setting stored as given', () => {
    const named = cli('types', 'update', 'shortText', '--max-chars', '80')
    expect(named.code, named.out).toBe(0)
    expect(file('shortText.type.ts')).toContain('maxChars: 80')
    const stored = cli(
      'types',
      'update',
      'shortText',
      '--set',
      'inputType=email',
      '--set',
      'notAThing=true',
    )
    expect(stored.code, stored.out).toBe(0)
    expect(file('shortText.type.ts')).toContain("inputType: 'email'")
    expect(file('shortText.type.ts')).toContain('notAThing: true')
    expect(cli('types', 'update', 'shortText', '--unset', 'notAThing').code).toBe(0)
    expect(file('shortText.type.ts')).not.toContain('notAThing')
  }, 30_000)

  test("a new preset's named settings, fractions included (story 357)", () => {
    const run = cli('types', 'update', 'rating', '--step', '0.5', '--max', '5', '--range')
    expect(run.code, run.out).toBe(0)
    expect(file('rating.type.ts')).toContain('step: 0.5')
    expect(file('rating.type.ts')).toContain('max: 5')
    expect(file('rating.type.ts')).toContain("editor: 'Umbraco.Slider.Range'")
    const wrong = cli('types', 'update', 'shortText', '--range')
    expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(wrong.out).toContain('--range does not apply to textstring')
    expect(cli('types', 'update', 'rating', '--step', 'half').code).not.toBe(0)
  }, 30_000)

  test('a block added and taken away', () => {
    expect(
      cli('types', 'update', 'pageBlocks', '--add-block', 'feature', '--block-label', 'Feature')
        .code,
    ).toBe(0)
    const shown = JSON.parse(cli('types', 'show', 'pageBlocks', '-o', 'json').out) as {
      blocks: Array<{ element: string }>
    }
    expect(shown.blocks.map((b) => b.element)).toEqual(['quote', 'feature'])
    expect(cli('types', 'update', 'pageBlocks', '--remove-block', 'feature').code).toBe(0)
    const unknown = cli('types', 'update', 'pageBlocks', '--add-block', 'nothingLikeIt')
    expect(unknown.code).toBe(ERROR_KINDS.refused.exitCode)
  }, 30_000)

  test('a start node by a content file’s path, the same key everywhere', () => {
    const run = cli('types', 'update', 'pagePicker', '--start-at', '/Home/News')
    expect(run.code, run.out).toBe(0)
    expect(file('pagePicker.type.ts')).toContain(seedKey('content/home/news'))
    expect(cli('types', 'update', 'pagePicker', '--start-at', 'none').code).toBe(0)
    expect(file('pagePicker.type.ts')).not.toContain(seedKey('content/home/news'))
    expect(cli('types', 'update', 'pagePicker', '--start-at', '/Nowhere').code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
  }, 30_000)

  test('a built-in data type is not changed; a flag for the other kind is refused', () => {
    const builtIn = cli('types', 'update', 'textstring', '--set', 'maxChars=10')
    expect(builtIn.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(builtIn.out).toContain('types new data-type')
    const wrong = cli('types', 'update', 'shortText', '--allow-child', 'contentPage')
    expect(wrong.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(wrong.out).toContain('--allow-child is for types')
    const other = cli('types', 'update', 'contentPage', '--max-chars', '3')
    expect(other.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 30_000)

  test('removed when nothing uses it; refused, naming the properties, when something does', () => {
    const used = cli('types', 'remove', 'shortText')
    expect(used.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(used.out).toContain('contentPage.title')
    const removed = cli('types', 'remove', 'unused')
    expect(removed.code, removed.out).toBe(0)
    expect(cli('types', 'show', 'unused').code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 30_000)

  test('types editors lists them with their flags, and nothing names a file', () => {
    const editors = cli('types', 'editors')
    expect(editors.code).toBe(0)
    expect(editors.out).toContain('textstring')
    expect(editors.out).toContain('--max-chars')
    expect(editors.out).toContain('--set <setting>=<value>')
    expect(editors.out).toContain('slider')
    expect(editors.out).toContain('--range')
    expect(editors.out).toContain('member-group-picker')
    const one = cli('types', 'editors', 'Umbraco.Slider')
    expect(one.code, one.out).toBe(0)
    expect(one.out).toContain('Umb.PropertyEditorUi.Slider')
    expect(one.out).toContain('validationRange')
    const all = cli('types', 'editors', '--all', '-o', 'json')
    const items = (JSON.parse(all.out) as { items: Array<{ editor: string; editorUi: string }> })
      .items
    expect(items.find((item) => item.editor === 'code')?.editorUi).toBe(
      'Umb.PropertyEditorUi.CodeEditor',
    )
    const nothing = cli('types', 'editors', 'slidr')
    expect(nothing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(nothing.out).toContain('slider')
    for (const run of [editors, cli('types', 'update', 'shortText', '--max-chars', '70')])
      expect(run.out).not.toMatch(/\.type\.ts|schema\//i)
  }, 30_000)
})
