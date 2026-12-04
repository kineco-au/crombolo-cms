import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import {
  type DefinedKind,
  type DefinitionChange,
  DefinitionWriteError,
  definitionEdits,
  definitionPath,
  definitionPlaces,
  hashSchemaSet,
  loadSchemaDirectory,
  newDefinitionEdit,
  patchDefinition,
  printDefinition,
  propertyKeyFor,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaProperty,
  typeKeyFor,
  writeContentType,
  writeDataType,
} from '@crombolo/schema'
import { TOML, TS } from './support/definitions-fixture.ts'

/**
 * Story 497: a save changes a definition's file where it differs from what it
 * should say, and nowhere else.
 */

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

interface Site {
  root: string
  dirs: { schemaDir: string; componentsDir: string }
  load(): ReturnType<typeof loadSchemaDirectory>
  read(path: string): string
  has(path: string): boolean
}

function site(files: Record<string, string>): Site {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-definitions-write-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const dirs = { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') }
  return {
    root,
    dirs,
    load: () => loadSchemaDirectory(dirs.schemaDir),
    read: (path) => readFileSync(join(root, path), 'utf8'),
    has: (path) => existsSync(join(root, path)),
  }
}

const typeOf = (s: Site, alias: string) =>
  structuredClone(s.load().set.contentTypes.find((t) => t.alias === alias)) as SchemaContentType
const dataTypeOf = (s: Site, alias: string) =>
  structuredClone(s.load().set.dataTypes.find((t) => t.alias === alias)) as SchemaDataType

/** Makes the change, writes what it asks for, and holds the files to reading back as the model. */
function save(s: Site, change: DefinitionChange): string[] {
  const edits = definitionEdits(s.load(), s.dirs, change)
  if (!edits) throw new Error('not a TypeScript definition')
  for (const edit of edits) {
    if (edit.next === null) rmSync(edit.file)
    else {
      mkdirSync(dirname(edit.file), { recursive: true })
      writeFileSync(edit.file, edit.next)
    }
  }
  const after = s.load()
  expect(after.problems).toEqual([])
  if (change.kind === 'data')
    expect(writeDataType(dataTypeOf(s, change.model.alias))).toBe(writeDataType(change.model))
  else expect(writeContentType(typeOf(s, change.model.alias))).toBe(writeContentType(change.model))
  return edits.map((e) => `${e.next === null ? 'removed' : 'wrote'} ${relative(s.root, e.file)}`)
}

/** The lines that differ between two texts, as `- was` and `+ now`. */
function changed(before: string, after: string): string[] {
  const was = before.split('\n')
  const now = after.split('\n')
  const common: number[][] = Array.from({ length: was.length + 1 }, () =>
    new Array<number>(now.length + 1).fill(0),
  )
  const at = (i: number, j: number) => common[i]?.[j] ?? 0
  for (let i = was.length - 1; i >= 0; i--)
    for (let j = now.length - 1; j >= 0; j--)
      (common[i] as number[])[j] =
        was[i] === now[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < was.length || j < now.length) {
    if (i < was.length && j < now.length && was[i] === now[j]) {
      i++
      j++
    } else if (j >= now.length || (i < was.length && at(i + 1, j) >= at(i, j + 1)))
      out.push(`- ${(was[i++] as string).trim()}`)
    else out.push(`+ ${(now[j++] as string).trim()}`)
  }
  return out
}

const CONTENT_PAGE = 'components/pages/contentPage.type.ts'

const NOTED = `// A page with notes in it.
import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const noted = pageType({
  name: 'Noted', // what editors see
  icon: 'icon-notepad',
  tabs: [
    // The first tab.
    {
      name: 'Content',
      properties: {
        // The heading.
        title: { type: textstring, name: 'Title', mandatory: true },

        // What a list shows.
        summary: {
          type: textarea,
          name: 'Summary', // kept short
          mandatory: false,
        },
        /* Last of all. */
        footer: { type: textstring, name: 'Footer' },
      },
    },
    {
      name: 'More',
      properties: {
        extra: { type: textstring, name: 'Extra' },
      },
    },
  ],
})
`
const noted = () => site({ 'components/pages/noted.type.ts': NOTED })
const NOTED_FILE = 'components/pages/noted.type.ts'
const edit = (mutate: (type: SchemaContentType) => void) => {
  const s = noted()
  const model = typeOf(s, 'noted')
  mutate(model)
  save(s, { kind: 'document', model })
  return changed(NOTED, s.read(NOTED_FILE))
}
const content = (type: SchemaContentType) => type.tabs[0]?.properties ?? []

describe('a new definition is written canonically (497)', () => {
  test('every type written from its model reads back as that model', () => {
    const toml = loadSchemaDirectory(site(TOML).dirs.schemaDir)
    const s = site({})
    const kindOf = (t: SchemaContentType): DefinedKind =>
      t.isElement ? 'block' : t.alias === 'pageMeta' ? 'composition' : 'page'
    const all: Array<[DefinedKind, SchemaContentType | SchemaDataType]> = [
      ...toml.set.contentTypes.map((t) => [kindOf(t), t] as [DefinedKind, SchemaContentType]),
      ...(toml.set.mediaTypes ?? []).map((t) => ['media', t] as [DefinedKind, SchemaContentType]),
      ...(toml.set.memberTypes ?? []).map((t) => ['member', t] as [DefinedKind, SchemaContentType]),
      ...toml.set.dataTypes.map((t) => ['data', t] as [DefinedKind, SchemaDataType]),
    ]
    const fileOf = new Map(
      all.map(([kind, model]) => [
        model.alias,
        definitionPath(
          s.dirs,
          kind,
          model.alias,
          'folder' in model && kind !== 'data' && kind !== 'media' && kind !== 'member'
            ? model.folder
            : undefined,
        ),
      ]),
    )
    const places = {
      ...definitionPlaces({ files: new Map() }, s.dirs),
      fileOf: (_: DefinedKind, alias: string) => fileOf.get(alias),
    }
    for (const [kind, model] of all) {
      const file = fileOf.get(model.alias) as string
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, printDefinition(kind, model, file, places))
    }
    const written = s.load()
    expect(written.problems).toEqual([])
    expect(hashSchemaSet(written.set)).toBe(hashSchemaSet(toml.set))
    expect(
      s.read('components/pages/blog/posts/blogPost.type.ts'),
    ).toBe(`import { pageType, textstring } from '@crombolo/crombolo/schema'

export const blogPost = pageType({
  name: 'Blog Post',
  siteSearch: false,
  tabs: [{ name: 'Content', properties: { title: { type: textstring, name: 'Title' } } }],
})
`)
    expect(s.read('schema/media-types/diagram.type.ts')).toContain(
      '  get allowChildren() {\n    return [diagram, Image]\n  },\n',
    )
  })

  test('a type saved as it is changes nothing, whatever its layout', () => {
    const s = site(TS)
    const loaded = s.load()
    const places = definitionPlaces(loaded, s.dirs)
    for (const def of loaded.definitions.values()) {
      const model =
        def.kind === 'data'
          ? loaded.set.dataTypes.find((d) => d.alias === def.alias)
          : [
              ...loaded.set.contentTypes,
              ...(loaded.set.mediaTypes ?? []),
              ...(loaded.set.memberTypes ?? []),
            ].find((t) => t.alias === def.alias)
      expect(patchDefinition(def, model as SchemaContentType, places), def.shown).toBe(def.source)
    }
  })

  test('a new type on a site of definitions is one, unless it names something still in TOML', () => {
    const s = site({
      ...TS,
      'schema/data-types/old-picker.toml':
        '[data-type]\nalias = "oldPicker"\nname = "Old"\neditor = "Umbraco.TextBox"\n',
    })
    const model = {
      ...typeOf(s, 'siteSettings'),
      alias: 'landing',
      name: 'Landing',
      siteSettings: undefined,
      folder: 'campaigns',
    }
    model.properties = [
      {
        ...(typeOf(s, 'heroBlock').properties[0] as SchemaContentType['properties'][0]),
        alias: 'heading',
      },
    ]
    const made = newDefinitionEdit(s.load(), s.dirs, { kind: 'document', model })
    expect(relative(s.root, made?.file ?? '')).toBe('components/pages/campaigns/landing.type.ts')
    expect(made?.next).toContain("properties: { heading: { type: textstring, name: 'Heading' } },")
    ;(model.properties[0] as { type: string }).type = 'oldPicker'
    expect(newDefinitionEdit(s.load(), s.dirs, { kind: 'document', model })).toBeUndefined()
  })
})

describe('a save changes its own lines and no others (497)', () => {
  test("one property's name changes that line, comments above and below it included", () => {
    expect(
      edit((type) => {
        ;(content(type)[1] as { name: string }).name = 'Short summary'
      }),
    ).toEqual(["- name: 'Summary', // kept short", "+ name: 'Short summary', // kept short"])
  })

  test('a value on a line of several changes inside the line', () => {
    expect(
      edit((type) => {
        ;(content(type)[0] as { mandatory: boolean }).mandatory = false
      }),
    ).toEqual([
      "- title: { type: textstring, name: 'Title', mandatory: true },",
      "+ title: { type: textstring, name: 'Title', mandatory: false },",
    ])
  })

  test('a setting that is new is added after the line it follows, and one taken away goes alone', () => {
    expect(
      edit((type) => {
        type.description = 'Pages with notes'
        type.allowAtRoot = true
      }),
    ).toEqual(["+ description: 'Pages with notes',", '+ allowAtRoot: true,'])
    expect(
      edit((type) => {
        type.icon = 'icon-document'
      }),
      // A line that is written stays written, with what it now says.
    ).toEqual(["- icon: 'icon-notepad',", "+ icon: 'icon-document',"])
  })

  test('a property added lands in its tab, where the editor put it', () => {
    expect(
      edit((type) => {
        content(type).splice(1, 0, {
          ...(content(type)[0] as SchemaContentType['properties'][0]),
          alias: 'subtitle',
          name: 'Subtitle',
          mandatory: false,
        })
      }),
    ).toEqual(["+ subtitle: { type: textstring, name: 'Subtitle' },"])
  })

  test('a property removed takes its own comment with it and leaves the others theirs', () => {
    expect(
      edit((type) => {
        content(type).splice(1, 1)
      }),
    ).toEqual([
      "- import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'",
      "+ import { pageType, textstring } from '@crombolo/crombolo/schema'",
      '- ',
      '- // What a list shows.',
      '- summary: {',
      '- type: textarea,',
      "- name: 'Summary', // kept short",
      '- mandatory: false,',
      '- },',
    ])
  })

  test('a renamed property keeps its place and its comment, and says the key it had', () => {
    const had = propertyKeyFor(typeKeyFor('document', 'noted'), 'summary', new Map())
    expect(
      edit((type) => {
        const summary = content(type)[1] as SchemaProperty
        summary.alias = 'intro'
        summary.key = had
      }),
    ).toEqual(['- summary: {', '+ intro: {', `+ key: '${had}',`])
  })

  test('a property under a new name with another key is one removed and one added', () => {
    const lines = edit((type) => {
      const summary = content(type)[1] as SchemaProperty
      summary.alias = 'intro'
      summary.key = '11111111-2222-4333-8444-555555555555'
    })
    expect(lines).toContain('- // What a list shows.')
    expect(lines).toContain('- summary: {')
    expect(lines.filter((l) => l.startsWith('+'))).toEqual([
      "+ intro: { key: '11111111-2222-4333-8444-555555555555', type: textarea, name: 'Summary' },",
    ])
  })

  test('properties put in another order are moved as they were written', () => {
    const after = (() => {
      const s = noted()
      const model = typeOf(s, 'noted')
      content(model).reverse()
      save(s, { kind: 'document', model })
      return s.read(NOTED_FILE)
    })()
    expect(after).toContain(`      properties: {
        /* Last of all. */
        footer: { type: textstring, name: 'Footer' },

        // What a list shows.
        summary: {
          type: textarea,
          name: 'Summary', // kept short
          mandatory: false,
        },
        // The heading.
        title: { type: textstring, name: 'Title', mandatory: true },
      },`)
  })

  test('a property moved to another tab goes with its comment', () => {
    const s = noted()
    const model = typeOf(s, 'noted')
    const [summary] = content(model).splice(1, 1)
    model.tabs[1]?.properties.push(summary as SchemaContentType['properties'][0])
    save(s, { kind: 'document', model })
    expect(s.read(NOTED_FILE)).toContain(`      properties: {
        extra: { type: textstring, name: 'Extra' },

        // What a list shows.
        summary: {
          type: textarea,
          name: 'Summary', // kept short
          mandatory: false,
        },
      },`)
  })

  test('a renamed tab is the tab that holds the same properties', () => {
    expect(
      edit((type) => {
        ;(type.tabs[0] as { name: string }).name = 'Main'
      }),
    ).toEqual(["- name: 'Content',", "+ name: 'Main',"])
  })

  test('a tab added and a tab removed leave the others as they were', () => {
    expect(
      edit((type) => {
        type.tabs.pop()
        type.tabs.push({ name: 'Settings', properties: [], groups: [] })
      }),
    ).toEqual([
      '- {',
      "- name: 'More',",
      '- properties: {',
      "- extra: { type: textstring, name: 'Extra' },",
      '- },',
      '- },',
      "+ { name: 'Settings' },",
    ])
  })

  test('what a type names is imported, and what it no longer names is not', () => {
    const s = site(TS)
    const model = typeOf(s, 'contentPage')
    model.compositions = ['seoFields']
    model.allowChildren = ['contentPage', 'siteSettings']
    ;(model.tabs[0]?.properties[0] as { type: string }).type = 'textarea'
    save(s, { kind: 'document', model })
    expect(changed(TS[CONTENT_PAGE] as string, s.read(CONTENT_PAGE)).sort()).toEqual(
      [
        '+ textarea,',
        "- import { pageMeta } from '../compositions/pageMeta.type.ts'",
        "- import { blogPost } from './blog/posts/blogPost.type.ts'",
        "+ import { siteSettings } from './siteSettings.type.ts'",
        '- compositions: [seoFields, pageMeta],',
        '+ compositions: [seoFields],',
        '- return [contentPage, blogPost]',
        '+ return [contentPage, siteSettings]',
        '- type: textstring,',
        '+ type: textarea,',
      ].sort(),
    )
  })

  test('a list or an object on one line is written again when its shape changes', () => {
    const s = site(TS)
    const model = typeOf(s, 'contentPage')
    model.properties.push({
      ...(model.properties[0] as SchemaProperty),
      alias: 'pinned',
      name: 'Pinned',
    })
    model.cleanup.keepLatestPerDayForDays = 30
    save(s, { kind: 'document', model })
    expect(changed(TS[CONTENT_PAGE] as string, s.read(CONTENT_PAGE))).toEqual([
      '- cleanup: { prevent: true, keepAllNewerThanDays: 7 },',
      '+ cleanup: { prevent: true, keepAllNewerThanDays: 7, keepLatestPerDayForDays: 30 },',
      "- properties: { loose: { type: trueFalse, name: 'Loose' } },",
      '+ properties: {',
      "+ loose: { type: trueFalse, name: 'Loose' },",
      "+ pinned: { type: trueFalse, name: 'Pinned' },",
      '+ },',
    ])
  })

  test("a data type's config and blocks change where they differ", () => {
    const s = site(TS)
    const model = dataTypeOf(s, 'pageBlocks')
    model.config.gridColumns = 6
    model.config.maxItems = 4
    ;(model.blocks?.[0] as { label: string }).label = 'Hero'
    save(s, { kind: 'data', model })
    expect(
      changed(
        TS['schema/data-types/pageBlocks.type.ts'] as string,
        s.read('schema/data-types/pageBlocks.type.ts'),
      ),
    ).toEqual([
      "- config: { gridColumns: 12, layouts: ['wide', 'narrow'] },",
      "+ config: { gridColumns: 6, layouts: ['wide', 'narrow'], maxItems: 4 },",
      "- label: 'Hero: {=heading}',",
      "+ label: 'Hero',",
    ])
  })

  test('a key the sync gives is added where it differs from the one the alias gives', () => {
    expect(
      edit((type) => {
        type.key = '99999999-2222-4333-8444-555555555555'
        ;(content(type)[2] as SchemaProperty).key = '88888888-2222-4333-8444-555555555555'
      }),
    ).toEqual([
      "+ key: '99999999-2222-4333-8444-555555555555',",
      "- footer: { type: textstring, name: 'Footer' },",
      "+ footer: { key: '88888888-2222-4333-8444-555555555555', type: textstring, name: 'Footer' },",
    ])
  })
})

describe('a rename and a move take the file and every import of it (497)', () => {
  test("a renamed type's file, export and imports change together", () => {
    const s = site(TS)
    const model = typeOf(s, 'blogPost')
    model.key = typeKeyFor('document', 'blogPost')
    model.alias = 'article'
    expect(save(s, { kind: 'document', model, previousAlias: 'blogPost' })).toEqual([
      'removed components/pages/blog/posts/blogPost.type.ts',
      'wrote components/pages/blog/posts/article.type.ts',
      'wrote components/pages/contentPage.type.ts',
    ])
    expect(s.read('components/pages/blog/posts/article.type.ts')).toContain(
      `export const article = pageType({\n  key: '${model.key}',\n  name: 'Blog Post',`,
    )
    expect(changed(TS[CONTENT_PAGE] as string, s.read(CONTENT_PAGE))).toEqual([
      "- import { blogPost } from './blog/posts/blogPost.type.ts'",
      "+ import { article } from './blog/posts/article.type.ts'",
      '- return [contentPage, blogPost]',
      '+ return [contentPage, article]',
    ])
    expect(typeOf(s, 'contentPage').allowChildren).toEqual(['contentPage', 'article'])
  })

  test('a type moved to another folder takes its file, and its own imports and others follow', () => {
    const s = site(TS)
    const model = typeOf(s, 'contentPage')
    model.folder = 'general/text'
    expect(save(s, { kind: 'document', model })).toEqual([
      'removed components/pages/contentPage.type.ts',
      'wrote components/pages/general/text/contentPage.type.ts',
    ])
    expect(
      changed(
        TS[CONTENT_PAGE] as string,
        s.read('components/pages/general/text/contentPage.type.ts'),
      ),
    ).toEqual([
      "- import { pageBlocks } from '../../schema/data-types/pageBlocks.type.ts'",
      "- import { pageMeta } from '../compositions/pageMeta.type.ts'",
      "- import { blogPost } from './blog/posts/blogPost.type.ts'",
      "+ import { pageBlocks } from '../../../../schema/data-types/pageBlocks.type.ts'",
      "+ import { pageMeta } from '../../../compositions/pageMeta.type.ts'",
      "+ import { blogPost } from '../../blog/posts/blogPost.type.ts'",
    ])

    const block = typeOf(s, 'heroBlock')
    block.folder = 'banners'
    expect(save(s, { kind: 'document', model: block })).toEqual([
      'removed components/blocks/heroBlock.type.ts',
      'wrote components/blocks/banners/heroBlock.type.ts',
      'wrote schema/data-types/pageBlocks.type.ts',
    ])
    expect(s.read('schema/data-types/pageBlocks.type.ts')).toContain(
      "import { heroBlock } from '../../components/blocks/banners/heroBlock.type.ts'",
    )
  })
})

describe('a write that cannot be read back is not made (497)', () => {
  test('a type that names something still in TOML, or says what its kind cannot, is refused', () => {
    const s = site({
      ...TS,
      'schema/data-types/old-picker.toml':
        '[data-type]\nalias = "oldPicker"\nname = "Old"\neditor = "Umbraco.TextBox"\n',
    })
    const model = typeOf(s, 'heroBlock')
    ;(model.properties[0] as { type: string }).type = 'oldPicker'
    expect(() => definitionEdits(s.load(), s.dirs, { kind: 'document', model })).toThrow(
      DefinitionWriteError,
    )
    const root = typeOf(s, 'heroBlock')
    root.allowAtRoot = true
    expect(() => definitionEdits(s.load(), s.dirs, { kind: 'document', model: root })).toThrow(
      '"heroBlock" cannot be saved: a block is never at the root.',
    )
    const taken = typeOf(s, 'siteSettings')
    taken.alias = 'contentPage'
    expect(() =>
      definitionEdits(s.load(), s.dirs, {
        kind: 'document',
        model: taken,
        previousAlias: 'siteSettings',
      }),
    ).toThrow('components/pages/contentPage.type.ts is already there')
    expect(s.read('components/blocks/heroBlock.type.ts')).toBe(
      TS['components/blocks/heroBlock.type.ts'] as string,
    )
  })

  test("a type kept in TOML is not this writer's", () => {
    const s = site(TOML)
    expect(
      definitionEdits(s.load(), s.dirs, { kind: 'document', model: typeOf(s, 'heroBlock') }),
    ).toBeUndefined()
  })

  test('text with quotes, a backslash and a new line in it reads back as it was', () => {
    expect(
      edit((type) => {
        type.description = "It's a \\ page,\nof two lines"
      }),
    ).toEqual(["+ description: 'It\\'s a \\\\ page,\\nof two lines',"])
  })
})
