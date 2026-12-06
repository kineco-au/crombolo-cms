/**
 * The schema-as-code core: strict reading, whole-set validation, and a writer
 * that reads back. docs/schema-as-code.md.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  allProperties,
  BUILTIN_DATA_TYPE_ALIASES,
  definitionPath,
  definitionPlaces,
  hashSchemaSet,
  loadSchemaDirectory,
  printDefinition,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaSet,
  validateSchemaSet,
} from '@crombolo/schema'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'

const HOME_PAGE = `// a comment, which the model does not keep
import { pageType, richtext, seoFields, textarea, textstring, trueFalse } from '@crombolo/crombolo/schema'
import { textPage } from './textPage.type.ts'

export const homePage = pageType({
  key: '8c3a6c2e-5d4f-4d3e-9d6d-2b7f8a1c9e10',
  name: 'Home Page',
  description: 'The site landing page',
  notes: 'Owned by marketing.',
  icon: 'icon-home',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [textPage, homePage]
  },
  cleanup: { keepAllNewerThanDays: 7 },
  properties: { hidden: { type: trueFalse, name: 'Ungrouped' } },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
          mandatoryMessage: 'Please add a title',
        },
        bodyText: { type: richtext, name: 'Body' },
      },
    },
    {
      name: 'SEO',
      groups: [
        {
          name: 'Meta',
          properties: {
            metaDescription: {
              type: textarea,
              name: 'Meta description',
              regex: '^.{0,160}$',
              regexMessage: 'Keep it under 160 characters',
              default: '',
              since: '2.1',
            },
          },
        },
      ],
    },
  ],
})
`

const TEXT_PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const textPage = pageType({ name: 'Text Page' })
`

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A site's root holding these files; its schema folder is `schema/`. */
function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'bb-schema-'))
  made.push(root)
  return writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files })
}

const load = (files: Record<string, string>) => loadSchemaDirectory(join(site(files), 'schema'))
const said = (files: Record<string, string>) =>
  load(files).problems.map((p) => `${p.file} ${p.path ? `${p.path}: ` : ''}${p.message}`)

function set(overrides: Partial<SchemaSet> = {}): SchemaSet {
  return { version: '1.0', contentTypes: [], dataTypes: [], languages: [], ...overrides }
}

function type(alias: string, extra: Partial<SchemaContentType> = {}): SchemaContentType {
  return {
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
    ...extra,
  }
}

const prop = (alias: string, typeAlias = 'textstring', extra = {}) => ({
  alias,
  name: alias,
  type: typeAlias,
  mandatory: false,
  variesByCulture: false,
  variesBySegment: false,
  labelOnTop: false,
  ...extra,
})

describe('reading', () => {
  test('reads the documented example, with defaults applied', () => {
    const { set, problems } = load({
      'components/content-types/homePage.type.ts': HOME_PAGE,
      'components/content-types/textPage.type.ts': TEXT_PAGE,
    })
    expect(problems).toEqual([])
    const value = set.contentTypes.find((t) => t.alias === 'homePage')
    expect(value?.key).toBe('8c3a6c2e-5d4f-4d3e-9d6d-2b7f8a1c9e10')
    expect(value?.allowAtRoot).toBe(true)
    expect(value?.isElement).toBe(false)
    expect(value?.compositions).toEqual(['seoFields'])
    expect(value?.allowChildren).toEqual(['textPage', 'homePage'])
    expect(value?.cleanup).toEqual({ prevent: false, keepAllNewerThanDays: 7 })
    expect(value?.tabs.map((t) => t.name)).toEqual(['Content', 'SEO'])
    expect(value?.tabs[1]?.groups[0]?.properties[0]?.alias).toBe('metaDescription')
    expect(value?.tabs[1]?.groups[0]?.properties[0]?.default).toBe('')
    expect(value?.tabs[1]?.groups[0]?.properties[0]?.since).toBe('2.1')
    expect(value?.properties.map((p) => p.alias)).toEqual(['hidden'])
    expect(allProperties(value as SchemaContentType).map((p) => p.alias)).toEqual([
      'hidden',
      'title',
      'bodyText',
      'metaDescription',
    ])
  })

  test('rejects an unknown key, naming the file and where', () => {
    const { set, problems } = load({
      'components/content-types/a.type.ts': `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const a = pageType({ name: 'A', allowAtRooot: true })\n`,
    })
    expect(set.contentTypes).toEqual([])
    expect(problems).toHaveLength(1)
    expect(problems[0]?.file).toBe('components/content-types/a.type.ts')
    expect(problems[0]?.path).toBe('allowAtRooot')
    expect(problems[0]?.message).toContain('unknown key')
  })

  test('rejects a missing required key and a wrong type, reporting every problem', () => {
    const { problems } = load({
      'components/content-types/a.type.ts': `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const a = pageType({\n  name: 5,\n  tabs: [{ properties: { p: { name: 'P' } } }],\n})\n`,
    })
    expect(problems.map((p) => p.path).sort()).toEqual([
      'name',
      'tabs[0].name',
      'tabs[0].properties.p.type',
    ])
  })

  test('reports a file that does not parse with its name', () => {
    const { problems } = load({
      'components/data-types/bad.type.ts': 'export const bad = dataType({',
    })
    expect(problems[0]?.file).toBe('components/data-types/bad.type.ts')
  })

  test('reads data types, languages and the schema version', () => {
    const { set, problems } = load({
      'schema/schema.ts': schemaTs('2.1'),
      'components/data-types/shortText.type.ts': `import { dataType } from '@crombolo/crombolo/schema'\n\nexport const shortText = dataType({\n  name: 'Short',\n  editor: 'Umbraco.TextBox',\n  config: { maxChars: 80 },\n})\n`,
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'\n\nexport const enUS = language({ iso: 'en-US', name: 'English', default: true })\n\nexport const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })\n`,
    })
    expect(problems).toEqual([])
    expect(set.dataTypes).toEqual([
      {
        key: undefined,
        alias: 'shortText',
        name: 'Short',
        notes: undefined,
        editor: 'Umbraco.TextBox',
        editorUi: undefined,
        config: { maxChars: 80 },
        since: undefined,
      },
    ])
    expect(set.languages).toEqual([
      { iso: 'en-US', name: 'English', default: true, mandatory: false, fallback: undefined },
      { iso: 'da-DK', name: 'Danish', default: false, mandatory: false, fallback: 'en-US' },
    ])
    expect(set.version).toBe('2.1')
  })

  test("reads a type's seo, and refuses one on a media type (story 317)", () => {
    const post = (seo: string) =>
      load({
        'components/content-types/post.type.ts': `import { imageMediaPicker, pageType, textstring } from '@crombolo/crombolo/schema'\n\nexport const post = pageType({\n  name: 'Post',\n  seo: ${seo},\n  properties: { heading: { type: textstring, name: 'Heading' }, hero: { type: imageMediaPicker, name: 'Hero' } },\n})\n`,
      })
    const read = post("{ title: '{heading} | {#site.name}', image: 'hero' }")
    expect(read.problems).toEqual([])
    expect(read.set.contentTypes[0]?.seo).toEqual({
      title: '{heading} | {#site.name}',
      image: 'hero',
    })
    expect(post("{ title: 'x', colour: 'red' }").problems.map((p) => p.path)).toEqual([
      'seo.colour',
    ])
    expect(
      said({
        'components/media-types/m.type.ts': `import { mediaType } from '@crombolo/crombolo/schema'\n\nexport const m = mediaType({ name: 'M', seo: { title: 'x' } })\n`,
      }).length,
    ).toBeGreaterThan(0)
  })
})

describe('the writer', () => {
  /** The file written for a model, in a fresh site's folders. */
  function written(kind: 'page' | 'data', model: SchemaContentType | SchemaDataType) {
    const root = site({})
    const dirs = { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') }
    const file = definitionPath(dirs, kind, model.alias, undefined)
    const text = printDefinition(kind, model, file, definitionPlaces({ files: new Map() }, dirs))
    writeFiles(root, { [file.slice(root.length + 1)]: text })
    return { text, loaded: loadSchemaDirectory(dirs.schemaDir) }
  }

  test('a config key cannot write code of its own, however it is spelled', () => {
    // A value alias arrives from the API, so it is the one key in the writer
    // that is not ours: bare, it could close the object and say anything.
    const d: SchemaDataType = {
      alias: 'shortText',
      name: 'Short',
      editor: 'Umbraco.TextBox',
      editorUi: 'Umb.PropertyEditorUi.TextBox',
      config: { "a'\nb: 1 }) ; evil({": 2, 'plain-key': 'kept' },
      key: undefined,
      notes: undefined,
      since: undefined,
    }
    const { text, loaded } = written('data', d)
    expect(text.match(/^export /gm)).toHaveLength(1)
    expect(loaded.problems).toEqual([])
    expect(loaded.set.dataTypes[0]?.config).toEqual(d.config)
  })

  test('omits defaults so files stay short', () => {
    const { text, loaded } = written('page', type('plain'))
    expect(text).toBe(
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const plain = pageType({\n  name: 'plain',\n})\n",
    )
    expect(loaded.problems).toEqual([])
  })
})

describe('validation', () => {
  test('a coherent set has no problems', () => {
    const problems = validateSchemaSet(
      set({
        contentTypes: [
          type('seo', { isElement: true, properties: [prop('metaTitle')] }),
          type('home', {
            allowAtRoot: true,
            compositions: ['seo'],
            allowChildren: ['text'],
            tabs: [{ name: 'Content', properties: [prop('title')], groups: [] }],
          }),
          type('text'),
        ],
        languages: [{ iso: 'en-US', name: 'English', default: true, mandatory: true }],
      }),
      { componentAliases: new Set(['home']) },
    )
    expect(problems).toEqual([])
  })

  test("an [seo] table names the type's properties, and its image a media picker (story 317)", () => {
    const post = (seo: SchemaContentType['seo']) =>
      validateSchemaSet(
        set({
          contentTypes: [
            type('base', { isElement: true, properties: [prop('summary')] }),
            type('post', {
              compositions: ['base'],
              properties: [prop('heading'), prop('hero', 'imageMediaPicker')],
              seo,
            }),
          ],
        }),
      ).map((p) => `${p.path}: ${p.message}`)
    expect(
      post({ title: '{heading} | {#site.name}', description: '{summary}', image: 'hero' }),
    ).toEqual([])
    expect(post({ image: '9a1f3c2e-0000-4000-8000-000000000001' })).toEqual([])
    expect(post({ title: '{headline}', image: 'heading' })).toEqual([
      'seo.title: "post" has no property "headline"',
      'seo.image: "heading" is not a media picker, so it cannot be the sharing image',
    ])
  })

  test('reports every kind of reference problem at once', () => {
    const problems = validateSchemaSet(
      set({
        contentTypes: [
          type('a', {
            compositions: ['b'],
            allowChildren: ['nope'],
            properties: [prop('x', 'unknownType'), prop('x')],
          }),
          type('b', { compositions: ['a'] }),
          type('c'),
          type('c'),
        ],
        languages: [
          { iso: 'en-US', name: 'E', default: true, mandatory: false },
          { iso: 'da-DK', name: 'D', default: true, mandatory: false, fallback: 'sv-SE' },
        ],
      }),
      { componentAliases: new Set() },
    )
    const messages = problems.map((p) => p.message)
    expect(messages.some((m) => m.includes('duplicate type alias "c"'))).toBe(true)
    expect(messages.some((m) => m.includes('unknown data type "unknownType"'))).toBe(true)
    expect(messages.some((m) => m === 'duplicate property alias')).toBe(true)
    expect(messages.some((m) => m.includes('unknown type "nope"'))).toBe(true)
    expect(messages.some((m) => m.includes('composition cycle: a -> b -> a'))).toBe(true)
    expect(messages.some((m) => m.includes('exactly one language must be default; found 2'))).toBe(
      true,
    )
    expect(messages.some((m) => m.includes('unknown language "sv-SE"'))).toBe(true)
  })

  test('a culture-variant property needs a culture-variant type', () => {
    const problems = validateSchemaSet(
      set({
        contentTypes: [
          type('a', { properties: [prop('x', 'textstring', { variesByCulture: true })] }),
        ],
      }),
    )
    expect(problems.map((p) => p.path)).toEqual(['property "x".varies-by-culture'])
  })

  test('built-in data types need no file, and can be overridden', () => {
    expect(BUILTIN_DATA_TYPE_ALIASES.has('textstring')).toBe(true)
    const problems = validateSchemaSet(
      set({
        dataTypes: [{ alias: 'textstring', name: 'Mine', editor: 'Umbraco.TextBox', config: {} }],
        contentTypes: [type('a', { properties: [prop('x', 'textstring')] })],
      }),
    )
    expect(problems).toEqual([])
  })

  test('versions must be dotted numbers', () => {
    const problems = validateSchemaSet(
      set({ version: 'v2', contentTypes: [type('a', { since: 'soon' })] }),
    )
    expect(problems.map((p) => p.path).sort()).toEqual(['content-type.since', 'schema.version'])
  })
})

describe('loading a directory', () => {
  function scaffold(): string {
    return join(
      site({
        'schema/schema.ts': schemaTs('1.2'),
        'components/content-types/homePage.type.ts': HOME_PAGE,
        'components/content-types/textPage.type.ts': TEXT_PAGE,
        'components/data-types/shortText.type.ts': `import { dataType } from '@crombolo/crombolo/schema'\n\nexport const shortText = dataType({ name: 'Short', editor: 'Umbraco.TextBox' })\n`,
        'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'\n\nexport const enUS = language({ iso: 'en-US', name: 'English', default: true })\n`,
      }),
      'schema',
    )
  }

  test('assembles the set and remembers each file', () => {
    const dir = scaffold()
    const loaded = loadSchemaDirectory(dir)
    expect(loaded.problems).toEqual([])
    expect(loaded.set.version).toBe('1.2')
    expect(loaded.set.contentTypes.map((t) => t.alias).sort()).toEqual(['homePage', 'textPage'])
    expect(loaded.set.dataTypes.map((d) => d.alias)).toEqual(['shortText'])
    expect(loaded.set.languages[0]?.iso).toBe('en-US')
    expect(loaded.files.get('homePage')).toBe(
      join(dir, '..', 'components', 'content-types', 'homePage.type.ts'),
    )
  })

  test('problems carry a site-relative file path', () => {
    const dir = scaffold()
    writeFileSync(
      join(dir, '..', 'components', 'data-types', 'bad.type.ts'),
      "import { dataType } from '@crombolo/crombolo/schema'\n\nexport const bad = dataType({ name: 'Bad', editor: 'Umbraco.TextBox', colour: 'red' })\n",
    )
    const loaded = loadSchemaDirectory(dir)
    expect(loaded.problems[0]?.file).toBe('components/data-types/bad.type.ts')
  })

  test('the hash ignores order, whitespace and comments, and notices meaning', () => {
    const a = loadSchemaDirectory(scaffold()).set
    const b: SchemaSet = { ...a, contentTypes: [...a.contentTypes].reverse() }
    expect(hashSchemaSet(a)).toBe(hashSchemaSet(b))
    const dir = scaffold()
    writeFileSync(
      join(dir, '..', 'components', 'content-types', 'homePage.type.ts'),
      `${HOME_PAGE}\n// trailing comment\n\n`,
    )
    expect(hashSchemaSet(loadSchemaDirectory(dir).set)).toBe(hashSchemaSet(a))
    const changed: SchemaSet = {
      ...a,
      contentTypes: a.contentTypes.map((t) =>
        t.alias === 'homePage' ? { ...t, name: 'Renamed' } : t,
      ),
    }
    expect(hashSchemaSet(changed)).not.toBe(hashSchemaSet(a))
  })
})
