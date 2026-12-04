import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  DefinitionSyntaxError,
  hashSchemaSet,
  loadSchemaDirectory,
  parseDefinition,
} from '@crombolo/schema'

/**
 * Story 496: a content type is a TypeScript file in a restricted form, read and
 * never run, and gives the model the same type in TOML gives.
 */

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A site's folder with these files in it; the schema folder is `schema/`. */
function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-definitions-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'schema')
}

const load = (files: Record<string, string>) => loadSchemaDirectory(site(files))
const said = (files: Record<string, string>) =>
  load(files).problems.map(
    (p) => `${p.file}:${p.line ?? '-'} ${p.path ? `${p.path}: ` : ''}${p.message}`,
  )

const IMPORTS = "import { pageType, textstring } from '@crombolo/crombolo/schema'\n"
const page = (name: string, body = '') =>
  `${IMPORTS}export const ${name} = pageType({ name: '${name}', ${body} })\n`

const TOML: Record<string, string> = {
  'schema/content-types/page-meta.toml': `[content-type]
alias = "pageMeta"
name = "Page meta"
icon = "icon-tag"

[[property]]
alias = "summary"
name = "Summary"
type = "textarea"
`,
  'schema/content-types/content-page.toml': `[content-type]
key = "0b5f3a52-7c1d-4e7a-9a0e-3c6d1f2b8a41"
alias = "contentPage"
name = "Content Page"
description = "A page of text"
icon = "icon-document"
allow-at-root = true
varies-by-culture = true
compositions = ["seoFields", "pageMeta"]
allow-children = ["contentPage", "blogPost"]
collection = "listViewContent"
since = "1.2.0"

[content-type.cleanup]
prevent = true
keep-all-newer-than-days = 7

[seo]
title = "title"

[[property]]
alias = "loose"
name = "Loose"
type = "trueFalse"

[[group]]
name = "Outside"

[[group.property]]
alias = "note"
name = "Note"
type = "textstring"

[[tab]]
name = "Content"
alias = "content"

[[tab.property]]
alias = "title"
name = "Title"
description = "Shown as the heading"
type = "textstring"
mandatory = true
mandatory-message = "A page needs a title"
varies-by-culture = true
site-search = "high"

[[tab.property]]
alias = "blocks"
name = "Blocks"
type = "pageBlocks"
label-on-top = true
searchable = false

[[tab.group]]
name = "More"

[[tab.group.property]]
alias = "ranking"
name = "Ranking"
type = "numeric"
default = 3
site-search = false
`,
  'schema/content-types/blog-post.toml': `[content-type]
alias = "blogPost"
name = "Blog Post"
folder = "blog/posts"
site-search = false

[[tab]]
name = "Content"

[[tab.property]]
alias = "title"
name = "Title"
type = "textstring"
`,
  'schema/content-types/site-settings.toml': `[content-type]
alias = "siteSettings"
name = "Site Settings"
site-settings = true
`,
  'schema/content-types/hero-block.toml': `[content-type]
alias = "heroBlock"
name = "Hero"
is-element = true
allow-in-library = true

[[property]]
alias = "heading"
name = "Heading"
type = "textstring"
`,
  'schema/data-types/page-blocks.toml': `[data-type]
alias = "pageBlocks"
name = "Page Blocks"
editor = "Umbraco.BlockGrid"
editor-ui = "Umb.PropertyEditorUi.BlockGrid"

[data-type.config]
gridColumns = 12
layouts = ["wide", "narrow"]

[[data-type.block]]
element = "heroBlock"
settings = "heroBlock"
label = "Hero: {=heading}"
allow-at-root = true
column-spans = [6, 12]
area-columns = 12

[data-type.block.row-span]
min = 1
max = 2

[[data-type.block.area]]
alias = "main"
column-span = 8
allow = ["heroBlock", { element = "heroBlock", max = 2 }, { group = "Text" }]
`,
  'schema/media-types/diagram.toml': `[media-type]
alias = "diagram"
name = "Diagram"
icon = "icon-chart"
allow-at-root = true
allow-children = ["diagram", "Image"]

[[property]]
alias = "caption"
name = "Caption"
type = "textstring"
`,
  'schema/member-types/subscriber.toml': `[member-type]
alias = "subscriber"
name = "Subscriber"

[[property]]
alias = "phone"
name = "Phone"
type = "textstring"
member-can-view = true
member-can-edit = false
sensitive = true
`,
}

const TS: Record<string, string> = {
  'components/compositions/pageMeta.ts': `import { composition, textarea } from '@crombolo/crombolo/schema'

export const pageMeta = composition({
  name: 'Page meta',
  icon: 'icon-tag',
  properties: { summary: { type: textarea, name: 'Summary' } },
})
`,
  'components/pages/contentPage.ts': `// A page of text, and the type most pages are.
import {
  listViewContent,
  numeric,
  pageType,
  seoFields,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../schema/data-types/pageBlocks.ts'
import { pageMeta } from '../compositions/pageMeta.ts'
import { blogPost } from './blog/posts/blogPost.ts'

export const contentPage = pageType({
  key: '0b5f3a52-7c1d-4e7a-9a0e-3c6d1f2b8a41',
  name: 'Content Page',
  description: 'A page of text',
  icon: 'icon-document',
  allowAtRoot: true,
  variesByCulture: true,
  compositions: [seoFields, pageMeta],
  get allowChildren() {
    return [contentPage, blogPost]
  },
  collection: listViewContent,
  since: '1.2.0',
  cleanup: { prevent: true, keepAllNewerThanDays: 7 },
  seo: { title: 'title' },
  properties: { loose: { type: trueFalse, name: 'Loose' } },
  groups: [{ name: 'Outside', properties: { note: { type: textstring, name: 'Note' } } }],
  tabs: [
    {
      name: 'Content',
      alias: 'content',
      properties: {
        // The heading, and what a search result shows.
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the heading',
          mandatory: true,
          mandatoryMessage: 'A page needs a title',
          variesByCulture: true,
          siteSearch: 'high',
        },
        blocks: { type: pageBlocks, name: 'Blocks', labelOnTop: true, searchable: false },
      },
      groups: [
        {
          name: 'More',
          properties: {
            ranking: { type: numeric, name: 'Ranking', default: 3, siteSearch: false },
          },
        },
      ],
    },
  ],
})
`,
  'components/pages/blog/posts/blogPost.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const blogPost = pageType({
  name: 'Blog Post',
  siteSearch: false,
  tabs: [{ name: 'Content', properties: { title: { type: textstring, name: 'Title' } } }],
})
`,
  'components/pages/siteSettings.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({ name: 'Site Settings', siteSettings: true })
`,
  'components/blocks/heroBlock.ts': `import { blockType, textstring } from "@crombolo/crombolo/schema";

export const heroBlock = blockType({
  name: "Hero",
  allowInLibrary: true,
  properties: { heading: { type: textstring, name: \`Heading\` } },
});
`,
  'schema/data-types/pageBlocks.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { heroBlock } from '../../components/blocks/heroBlock.ts'

export const pageBlocks = dataType({
  name: 'Page Blocks',
  editor: 'Umbraco.BlockGrid',
  editorUi: 'Umb.PropertyEditorUi.BlockGrid',
  config: { gridColumns: 12, layouts: ['wide', 'narrow'] },
  blocks: [
    {
      element: heroBlock,
      settings: heroBlock,
      label: 'Hero: {=heading}',
      allowAtRoot: true,
      columnSpans: [6, 12],
      areaColumns: 12,
      rowSpan: { min: 1, max: 2 },
      areas: [
        {
          alias: 'main',
          columnSpan: 8,
          allow: [heroBlock, { element: heroBlock, max: 2 }, { group: 'Text' }],
        },
      ],
    },
  ],
})
`,
  'schema/media-types/diagram.ts': `import { Image, mediaType, textstring } from '@crombolo/crombolo/schema'

export const diagram = mediaType({
  name: 'Diagram',
  icon: 'icon-chart',
  allowAtRoot: true,
  get allowChildren() {
    return [diagram, Image]
  },
  properties: { caption: { type: textstring, name: 'Caption' } },
})
`,
  'schema/member-types/subscriber.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const subscriber = memberType({
  name: 'Subscriber',
  properties: {
    phone: {
      type: textstring,
      name: 'Phone',
      memberCanView: true,
      memberCanEdit: false,
      sensitive: true,
    },
  },
})
`,
}

const byAlias = <T extends { alias: string }>(list: readonly T[] = []) =>
  [...list].sort((a, b) => a.alias.localeCompare(b.alias))

describe('a type written in TypeScript is the type written in TOML (496)', () => {
  test('the two give one model and one hash', () => {
    const toml = load(TOML)
    const ts = load(TS)
    expect(toml.problems).toEqual([])
    expect(ts.problems).toEqual([])
    expect(byAlias(ts.set.contentTypes)).toEqual(byAlias(toml.set.contentTypes))
    expect(byAlias(ts.set.dataTypes)).toEqual(byAlias(toml.set.dataTypes))
    expect(byAlias(ts.set.mediaTypes)).toEqual(byAlias(toml.set.mediaTypes))
    expect(byAlias(ts.set.memberTypes)).toEqual(byAlias(toml.set.memberTypes))
    expect(hashSchemaSet(ts.set)).toBe(hashSchemaSet(toml.set))
    expect(ts.set.contentTypes.find((t) => t.alias === 'blogPost')?.folder).toBe('blog/posts')
    expect(ts.set.contentTypes.find((t) => t.alias === 'heroBlock')?.isElement).toBe(true)
  })

  test('a comment, a reordering and another layout leave the hash as it was', () => {
    const before = hashSchemaSet(load(TS).set)
    const hero = `/* A hero. */
import { textstring, blockType } from '@crombolo/crombolo/schema'
export const heroBlock = blockType({
  properties: {
    heading: {
      name: 'Heading', // what it is called
      type: textstring,
    },
  },
  allowInLibrary: true,
  name: 'Hero',
})
// the end
`
    expect(hashSchemaSet(load({ ...TS, 'components/blocks/heroBlock.ts': hero }).set)).toBe(before)
  })

  test('the file map names each definition by its alias, as it does a TOML file', () => {
    const { files } = load(TS)
    expect(files.get('contentPage')).toEndWith('components/pages/contentPage.ts')
    expect(files.get('data-type:pageBlocks')).toEndWith('schema/data-types/pageBlocks.ts')
    expect(files.get('media-type:diagram')).toEndWith('schema/media-types/diagram.ts')
  })

  test('a site may hold both while it is converted, and the components folder may be elsewhere', () => {
    const mixed = load({
      'schema/content-types/hero-block.toml': TOML[
        'schema/content-types/hero-block.toml'
      ] as string,
      'components/pages/siteSettings.ts': TS['components/pages/siteSettings.ts'] as string,
    })
    expect(mixed.problems).toEqual([])
    expect(mixed.set.contentTypes.map((t) => t.alias).sort()).toEqual(['heroBlock', 'siteSettings'])

    const schemaDir = site({
      'views/pages/siteSettings.ts': TS['components/pages/siteSettings.ts'] as string,
    })
    expect(loadSchemaDirectory(schemaDir).set.contentTypes).toEqual([])
    const elsewhere = loadSchemaDirectory(schemaDir, {
      componentsDir: join(schemaDir, '..', 'views'),
    })
    expect(elsewhere.set.contentTypes.map((t) => t.alias)).toEqual(['siteSettings'])
  })
})

describe('a file is read and never run (496)', () => {
  test('a file that would run code when imported is refused without running it', () => {
    const marker = join(tmpdir(), `crombolo-definitions-ran-${process.pid}`)
    made.push(marker)
    const text = `${IMPORTS}import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(marker)}, 'ran')
export const sneaky = pageType({ name: 'Sneaky' })
`
    const problems = said({ 'components/pages/sneaky.ts': text })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toStartWith('components/pages/sneaky.ts:3 not a definition:')
    expect(Bun.file(marker).size).toBe(0)
  })

  test('code inside a definition is refused where it is, with what may stand there', () => {
    const text = page('home', "icon: process.env.ICON ?? 'icon-home'")
    expect(said({ 'components/pages/home.ts': text })).toEqual([
      "components/pages/home.ts:2 not a definition: `process` is used whole, as it was imported: a value is a string, a number, true, false, null, a list, an object or an imported name. In components/pages/ a .ts file is a type's definition; a helper goes in components/shared/",
    ])
  })
})

describe('what is outside the form is refused, named (496)', () => {
  const refused = (source: string) => {
    try {
      parseDefinition(source)
    } catch (error) {
      if (error instanceof DefinitionSyntaxError)
        return `${error.line}:${error.column} ${error.message}`
      throw error
    }
    return 'read'
  }
  const inside = (value: string) => refused(`export const a = pageType({ name: ${value} })`)

  test('nothing that computes a value is read', () => {
    expect(inside("'a' + 'b'")).toContain('`+` is not allowed')
    expect(inside('f()')).toContain('a call is not allowed')
    expect(inside('() => 1')).toContain('functions are not allowed')
    expect(inside(['`a$', '{b}`'].join(''))).toContain('a string cannot hold')
    expect(inside('a.b')).toContain('is used whole')
    expect(inside('cond ? 1 : 2')).toContain('`?` is not allowed')
    expect(inside("'a' as const")).toContain('`as` is not allowed')
    expect(inside('undefined')).toContain('leave the line out')
    expect(inside('0x10')).toContain('plain decimal')
    expect(refused('export const a = pageType({ ...b })')).toContain('a spread is not allowed')
    expect(refused('export const a = pageType({ [k]: 1 })')).toContain('a computed key')
    expect(refused('export const a = pageType({ f() { return 1 } })')).toContain(
      'a function is not allowed',
    )
    expect(refused("export const a = pageType({ name: 'x', name: 'y' })")).toContain(
      'is here twice',
    )
  })

  test('a file is imports and one exported call', () => {
    expect(refused('export function f() {}')).toBe('1:8 expected `const`, found `function`')
    expect(refused("import x from './x.ts'\nexport const a = pageType({})")).toContain(
      'an import names',
    )
    expect(refused("import { a as b } from './a.ts'\nexport const c = pageType({})")).toContain(
      'an import keeps its name',
    )
    expect(refused("import './x.ts'\nexport const a = pageType({})")).toContain('expected `{`')
    expect(refused('const a = 1\nexport const b = pageType({})')).toContain('expected an import')
    expect(refused('export const a = pageType({})\nexport const b = pageType({})')).toStartWith(
      '2:1 found `export` after the definition',
    )
    expect(refused('export default pageType({})')).toContain('exported by name')
    expect(refused('export const a = { name: 1 }')).toContain('the function that makes')
    expect(refused('export const a: PageType = pageType({})')).toContain('takes its type')
    expect(refused('')).toContain('a definition exports one thing')
    expect(refused("export const a = pageType({ name: 'never closed })")).toBe(
      '1:35 this string is never closed',
    )
  })

  test('a getter returns a list and nothing else', () => {
    expect(refused('export const a = pageType({ get allowChildren() { return [a] } })')).toBe(
      'read',
    )
    expect(refused('export const a = pageType({ get allowChildren() { return [a]; }, })')).toBe(
      'read',
    )
    expect(
      refused('export const a = pageType({ get allowChildren() { return all() } })'),
    ).toContain('expected a list')
    expect(
      refused('export const a = pageType({ get allowChildren() { log(); return [a] } })'),
    ).toContain('expected `return`')
  })

  test('what a file holds is kept with its place: values, comments and where they are', () => {
    const source = `// about\nimport { pageType } from 'x'\nexport const a = pageType({\n  // the name\n  name: "A\\u0041\\n", // said aloud\n  n: -1.5e2,\n  list: [true, null, 'it''s'.length ? 1 : 2],\n})`
    expect(refused(source)).toContain('7:')
    const syntax = parseDefinition(
      `// about\nimport { pageType } from 'x'\n// the type\nexport const a = pageType({\n  // the name\n  name: "A\\u0041\\n", // said aloud\n  n: -1.5e2,\n  list: [true, null],\n  /* nothing more */\n})\n`,
    )
    expect(syntax.imports[0]?.leading.map((c) => c.text)).toEqual(['// about'])
    expect(syntax.leading.map((c) => c.text)).toEqual(['// the type'])
    const [name, n, list] = syntax.argument.entries
    expect(name?.value).toMatchObject({ kind: 'string', value: 'AA\n' })
    expect(name?.leading.map((c) => c.text)).toEqual(['// the name'])
    expect(name?.trailing?.text).toBe('// said aloud')
    expect(n?.value).toMatchObject({ kind: 'number', value: -150 })
    expect(list?.value).toMatchObject({ kind: 'array', items: [{ value: true }, { kind: 'null' }] })
    expect(syntax.argument.inner.map((c) => c.text)).toEqual(['/* nothing more */'])
  })
})

describe('a definition is held to its folder, its name and its kind (496)', () => {
  test('a helper that disagrees with its folder is refused', () => {
    expect(said({ 'components/blocks/hero.ts': page('hero') })).toEqual([
      'components/blocks/hero.ts:2 `pageType` makes a page type, and this folder holds block types: use `blockType`, or move the file',
    ])
  })

  test('a helper file among the definitions is refused, and one in shared/ is not read', () => {
    const helper = 'export function formatDate(date: Date) {\n  return date.toISOString()\n}\n'
    expect(said({ 'components/pages/dates.ts': helper })).toEqual([
      "components/pages/dates.ts:1 not a definition: expected `const`, found `function`. In components/pages/ a .ts file is a type's definition; a helper goes in components/shared/",
    ])
    const shared = load({
      'components/shared/dates.ts': helper,
      'components/pages/home.tsx': helper,
    })
    expect(shared.problems).toEqual([])
    expect(shared.set.contentTypes).toEqual([])
  })

  test('two types with one alias are refused together, whatever folders they are in', () => {
    const block =
      "import { blockType } from '@crombolo/crombolo/schema'\nexport const hero = blockType({ name: 'Hero' })\n"
    expect(
      said({
        'components/pages/landing/hero.ts': page('hero'),
        'components/blocks/hero.ts': block,
      }),
    ).toEqual([
      'components/blocks/hero.ts:- "hero" is also the alias in components/pages/landing/hero.ts: an alias is one type\'s, wherever its file is',
    ])
    expect(
      said({
        'components/pages/hero.ts': page('hero'),
        'schema/content-types/hero.toml': '[content-type]\nalias = "hero"\nname = "Hero"\n',
      }),
    ).toEqual([
      'components/pages/hero.ts:- "hero" is also the alias in schema/content-types/hero.toml: an alias is one type\'s, wherever its file is',
    ])
  })

  test('a file is named for what it exports, and calls a function that makes a definition', () => {
    expect(said({ 'components/pages/home-page.ts': page('homePage') })).toEqual([
      "components/pages/home-page.ts:2 exports `homePage` from a file named home-page.ts: a definition's file is named for it",
    ])
    expect(
      said({ 'components/pages/home.ts': "export const home = defineType({ name: 'Home' })\n" }),
    ).toEqual([
      'components/pages/home.ts:1 `defineType` does not make a definition: a page type is made with `pageType`',
    ])
    expect(
      said({
        'components/pages/home.ts':
          "import { pageType } from './mine.ts'\nexport const home = pageType({ name: 'Home' })\n",
      }),
    ).toEqual([
      "components/pages/home.ts:2 `pageType` is imported from '@crombolo/crombolo/schema'",
    ])
  })

  test('a reference is an import, followed to its file and checked by kind', () => {
    const using = (line: string, imports = '') =>
      said({
        'components/pages/other.ts': page('other'),
        'components/pages/home.ts': `${IMPORTS}${imports}export const home = pageType({\n  name: 'Home',\n  ${line}\n})\n`,
      })
    const other = "import { other } from './other.ts'\n"
    expect(using('compositions: [other],', other)).toEqual([
      'components/pages/home.ts:5 compositions[0]: `other` is a page type, and this takes compositions',
    ])
    expect(using("properties: { title: { type: 'textstring', name: 'Title' } },")).toEqual([
      'components/pages/home.ts:4 properties.title.type: expected a data type by name, imported at the top of the file',
    ])
    expect(using('properties: { title: { type: richtext, name: "Title" } },')).toEqual([
      'components/pages/home.ts:4 properties.title.type: `richtext` is not imported',
    ])
    expect(using('properties: { title: { type: pageType, name: "Title" } },')).toEqual([
      'components/pages/home.ts:4 properties.title.type: `pageType` is not a data type',
    ])
    expect(using('compositions: [gone],', "import { gone } from './gone.ts'\n")).toEqual([
      'components/pages/home.ts:5 compositions[0]: `gone` comes from ./gone.ts, which is not a definition',
    ])
    expect(using('compositions: [seo],', "import { seo } from 'some-package'\n")).toEqual([
      "components/pages/home.ts:5 compositions[0]: `seo` comes from 'some-package': a definition is imported by its file's path, and a built-in from '@crombolo/crombolo/schema'",
    ])
    expect(using('icon: other,', other)).toEqual([
      'components/pages/home.ts:5 icon: `other` is a name, and this takes a value: a name stands only where a type is referred to',
    ])
  })

  test('allowed children are a getter, always, and may name the type itself', () => {
    const home = (line: string) =>
      said({
        'components/pages/home.ts': `${IMPORTS}export const home = pageType({\n  name: 'Home',\n  ${line}\n})\n`,
      })
    expect(home('get allowChildren() { return [home] },')).toEqual([])
    expect(home('allowChildren: [home],')).toEqual([
      'components/pages/home.ts:4 allowChildren: `allowChildren` is written as a getter, so that a type may allow itself: `get allowChildren() { return [ … ] }`',
    ])
    expect(home('get compositions() { return [] },')).toEqual([
      'components/pages/home.ts:4 compositions: only `allowChildren` is written as a getter: write `compositions: …`',
    ])
    expect(home('get allowChildren() { return [textstring] },')).toEqual([
      'components/pages/home.ts:4 allowChildren[0]: `textstring` is not a page type',
    ])
  })

  test('each kind takes only its own keys, and what the folder and the name say is not said twice', () => {
    const block = (line: string) =>
      said({
        'components/blocks/hero.ts': `import { blockType } from '@crombolo/crombolo/schema'\nexport const hero = blockType({\n  name: 'Hero',\n  ${line}\n})\n`,
      })
    expect(block('allowAtRoot: true,')).toEqual([
      'components/blocks/hero.ts:4 allowAtRoot: `allowAtRoot` is for a page type',
    ])
    expect(block('isElement: true,')).toEqual([
      'components/blocks/hero.ts:4 isElement: the folder says it: a block type is one under components/blocks/',
    ])
    expect(block("folder: 'Blocks',")).toEqual([
      'components/blocks/hero.ts:4 folder: the folder the file is in is its folder',
    ])
    expect(block("alias: 'hero',")).toEqual([
      'components/blocks/hero.ts:4 alias: the name the definition is exported as is its alias',
    ])
    expect(block("components: ['blocks/hero'],")).toEqual([
      "components/blocks/hero.ts:4 components: a type's template is the file of its name beside it",
    ])
    expect(block('colour: 1,')[0]).toStartWith(
      'components/blocks/hero.ts:4 colour: unknown key; expected one of key, name, description',
    )
  })

  test('what the model asks of a type is said where the file says it', () => {
    expect(
      said({
        'components/pages/home.ts': `${IMPORTS}export const home = pageType({\n  icon: 'icon-home',\n  tabs: [\n    {\n      name: 'Content',\n      properties: {\n        title: { type: textstring, mandatory: 'yes' },\n      },\n    },\n  ],\n})\n`,
      }),
    ).toEqual([
      'components/pages/home.ts:2 name: is required',
      'components/pages/home.ts:8 tabs[0].properties.title.name: is required',
      'components/pages/home.ts:8 tabs[0].properties.title.mandatory: expected true or false',
    ])
  })
})
