import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { OLD_LAYOUT_MESSAGE } from '@crombolo/core'
import {
  DefinitionSyntaxError,
  hashSchemaSet,
  loadSchemaDirectory,
  parseDefinition,
} from '@crombolo/schema'
import { TS } from './support/definitions-fixture.ts'

/**
 * Story 496: a content type is a TypeScript file in a restricted form, read and
 * never run.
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

const byAlias = <T extends { alias: string }>(list: readonly T[] = []) =>
  [...list].sort((a, b) => a.alias.localeCompare(b.alias))

describe('a type written in TypeScript (496)', () => {
  test('each kind reads, its folder and kind from where its file is', () => {
    const ts = load(TS)
    expect(ts.problems).toEqual([])
    expect(byAlias(ts.set.contentTypes).map((t) => t.alias)).toEqual([
      'blogPost',
      'contentPage',
      'heroBlock',
      'pageMeta',
      'siteSettings',
    ])
    expect(ts.set.dataTypes.map((t) => t.alias)).toEqual(['pageBlocks'])
    expect(ts.set.mediaTypes?.map((t) => t.alias)).toContain('diagram')
    expect(ts.set.memberTypes?.map((t) => t.alias)).toContain('subscriber')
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
    expect(
      hashSchemaSet(load({ ...TS, 'components/content-types/heroBlock.type.ts': hero }).set),
    ).toBe(before)
  })

  test('the file map names each definition by its alias', () => {
    const { files } = load(TS)
    expect(files.get('contentPage')).toEndWith('components/content-types/contentPage.type.ts')
    expect(files.get('data-type:pageBlocks')).toEndWith('components/data-types/pageBlocks.type.ts')
    expect(files.get('media-type:diagram')).toEndWith('components/media-types/diagram.type.ts')
  })

  test('the components folder may be elsewhere', () => {
    const schemaDir = site({
      'views/content-types/siteSettings.type.ts': TS[
        'components/content-types/siteSettings.type.ts'
      ] as string,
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
    const problems = said({ 'components/content-types/sneaky.type.ts': text })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toStartWith('components/content-types/sneaky.type.ts:3 not a definition:')
    expect(Bun.file(marker).size).toBe(0)
  })

  test('code inside a definition is refused where it is, with what may stand there', () => {
    const text = page('home', "icon: process.env.ICON ?? 'icon-home'")
    expect(said({ 'components/content-types/home.type.ts': text })).toEqual([
      "components/content-types/home.type.ts:2 not a definition: `process` is used whole, as it was imported: a value is a string, a number, true, false, null, a list, an object or an imported name. In components/content-types/ a .type.ts file is a type's definition",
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
    expect(refused("import x from './x.type.ts'\nexport const a = pageType({})")).toContain(
      'an import names',
    )
    expect(
      refused("import { a as b } from './a.type.ts'\nexport const c = pageType({})"),
    ).toContain('an import keeps its name')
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

  test('a string is what it says, its escapes and what is between them', () => {
    const written = String.raw`"é🐟 a\tb\\ \u{1F41F}\x41 \"q\" \
on\
"`
    const syntax = parseDefinition(
      `import { pageType } from 'x'\nexport const a = pageType({ name: ${written} })\n`,
    )
    expect(syntax.argument.entries[0]?.value).toMatchObject({
      kind: 'string',
      value: 'é🐟 a\tb\\ 🐟A "q" on',
    })
  })
})

describe('a definition is held to its folder, its name and its kind (496)', () => {
  test('page types, block types and compositions share a folder, the call saying which (520)', () => {
    const loaded = load({
      'components/content-types/mixed/card.type.ts':
        "import { blockType } from '@crombolo/crombolo/schema'\nexport const card = blockType({ name: 'Card' })\n",
      'components/content-types/mixed/seo.type.ts':
        "import { composition } from '@crombolo/crombolo/schema'\nexport const seo = composition({ name: 'SEO' })\n",
      'components/content-types/mixed/landing.type.ts': `${IMPORTS}import { seo } from './seo.type.ts'\nexport const landing = pageType({ name: 'Landing', compositions: [seo] })\n`,
    })
    expect(loaded.problems).toEqual([])
    expect(
      byAlias(loaded.set.contentTypes).map((t) => [t.alias, t.isElement, t.folder ?? '']),
    ).toEqual([
      ['card', true, 'mixed'],
      ['landing', false, 'mixed'],
      ['seo', false, 'mixed'],
    ])
  })

  test('a call that makes another kind is refused there (520)', () => {
    expect(
      said({
        'components/content-types/notes.type.ts':
          "import { mediaType } from '@crombolo/crombolo/schema'\nexport const notes = mediaType({ name: 'Notes' })\n",
      }),
    ).toEqual([
      "components/content-types/notes.type.ts:2 `mediaType` makes a media type, and this folder holds page types, block types, compositions or forms' types: move the file",
    ])
  })

  test('the old kind folders are not read (520), and are named for the command that moves them (521)', () => {
    const loaded = load({ 'components/pages/home.type.ts': page('home') })
    expect(loaded.problems).toEqual([
      { file: 'components/pages/', path: '', message: OLD_LAYOUT_MESSAGE },
    ])
    expect(loaded.set.contentTypes).toEqual([])
  })

  test('a helper file among the definitions is refused, and one in shared/ is not read', () => {
    const helper = 'export function formatDate(date: Date) {\n  return date.toISOString()\n}\n'
    expect(said({ 'components/content-types/dates.type.ts': helper })).toEqual([
      "components/content-types/dates.type.ts:1 not a definition: expected `const`, found `function`. In components/content-types/ a .type.ts file is a type's definition",
    ])
    const shared = load({
      'components/shared/dates.ts': helper,
      'components/content-types/home.tsx': helper,
    })
    expect(shared.problems).toEqual([])
    expect(shared.set.contentTypes).toEqual([])
  })

  test('two types with one alias are refused together, whatever folders they are in', () => {
    const block =
      "import { blockType } from '@crombolo/crombolo/schema'\nexport const hero = blockType({ name: 'Hero' })\n"
    expect(
      said({
        'components/content-types/landing/hero.type.ts': page('hero'),
        'components/content-types/hero.type.ts': block,
      }),
    ).toEqual([
      'components/content-types/landing/hero.type.ts:- "hero" is also the alias in components/content-types/hero.type.ts: an alias is one type\'s, wherever its file is',
    ])
  })

  test('a file is named for what it exports, and calls a function that makes a definition', () => {
    expect(said({ 'components/content-types/home-page.type.ts': page('homePage') })).toEqual([
      "components/content-types/home-page.type.ts:2 exports `homePage` from a file named home-page.type.ts: a definition's file is named for it",
    ])
    expect(
      said({
        'components/content-types/home.type.ts':
          "export const home = defineType({ name: 'Home' })\n",
      }),
    ).toEqual([
      'components/content-types/home.type.ts:1 `defineType` does not make a definition: a definition here is made with `pageType`, `blockType`, `composition` or `formType`',
    ])
    expect(
      said({
        'components/content-types/home.type.ts':
          "import { pageType } from './mine.type.ts'\nexport const home = pageType({ name: 'Home' })\n",
      }),
    ).toEqual([
      "components/content-types/home.type.ts:2 `pageType` is imported from '@crombolo/crombolo/schema'",
    ])
  })

  test('a reference is an import, followed to its file and checked by kind', () => {
    const using = (line: string, imports = '') =>
      said({
        'components/content-types/other.type.ts': page('other'),
        'components/content-types/home.type.ts': `${IMPORTS}${imports}export const home = pageType({\n  name: 'Home',\n  ${line}\n})\n`,
      })
    const other = "import { other } from './other.type.ts'\n"
    // A page type may be composed, as in Umbraco (story 507); a data type may not.
    expect(using('compositions: [other],', other)).toEqual([])
    expect(
      using(
        'compositions: [textstring],',
        "import { textstring } from '@crombolo/crombolo/schema'\n",
      ),
    ).toHaveLength(1)
    expect(using("properties: { title: { type: 'textstring', name: 'Title' } },")).toEqual([
      'components/content-types/home.type.ts:4 properties.title.type: expected a data type by name, imported at the top of the file',
    ])
    expect(using('properties: { title: { type: richtext, name: "Title" } },')).toEqual([
      'components/content-types/home.type.ts:4 properties.title.type: `richtext` is not imported',
    ])
    expect(using('properties: { title: { type: pageType, name: "Title" } },')).toEqual([
      'components/content-types/home.type.ts:4 properties.title.type: `pageType` is not a data type',
    ])
    expect(using('compositions: [gone],', "import { gone } from './gone.type.ts'\n")).toEqual([
      'components/content-types/home.type.ts:5 compositions[0]: imports ./gone.type.ts, which this site does not have',
    ])
    expect(using('compositions: [seo],', "import { seo } from 'some-package'\n")).toEqual([
      "components/content-types/home.type.ts:5 compositions[0]: `seo` comes from 'some-package': a definition is imported by its file's path, and a built-in from '@crombolo/crombolo/schema'",
    ])
    expect(using('icon: other,', other)).toEqual([
      'components/content-types/home.type.ts:5 icon: `other` is a name, and this takes a value: a name stands only where a type is referred to',
    ])
  })

  test('allowed children are a getter, always, and may name the type itself', () => {
    const home = (line: string) =>
      said({
        'components/content-types/home.type.ts': `${IMPORTS}export const home = pageType({\n  name: 'Home',\n  ${line}\n})\n`,
      })
    expect(home('get allowChildren() { return [home] },')).toEqual([])
    expect(home('allowChildren: [home],')).toEqual([
      'components/content-types/home.type.ts:4 allowChildren: `allowChildren` is written as a getter, so that a definition may name itself: `get allowChildren() { return [ … ] }`',
    ])
    expect(home('get compositions() { return [] },')).toEqual([
      'components/content-types/home.type.ts:4 compositions: only `allowChildren` is written as a getter: write `compositions: …`',
    ])
    expect(home('get allowChildren() { return [textstring] },')).toEqual([
      'components/content-types/home.type.ts:4 allowChildren[0]: `textstring` is not a page type',
    ])
  })

  test('each kind takes only its own keys, and what the folder and the name say is not said twice', () => {
    const block = (line: string) =>
      said({
        'components/content-types/hero.type.ts': `import { blockType } from '@crombolo/crombolo/schema'\nexport const hero = blockType({\n  name: 'Hero',\n  ${line}\n})\n`,
      })
    expect(block('allowAtRoot: true,')).toEqual([
      'components/content-types/hero.type.ts:4 allowAtRoot: `allowAtRoot` is for a page type',
    ])
    expect(block('isElement: true,')).toEqual([
      'components/content-types/hero.type.ts:4 isElement: the call says it: a block type is made with `blockType`',
    ])
    expect(block("folder: 'Blocks',")).toEqual([
      'components/content-types/hero.type.ts:4 folder: the folder the file is in is its folder',
    ])
    expect(block("alias: 'hero',")).toEqual([
      'components/content-types/hero.type.ts:4 alias: the name the definition is exported as is its alias',
    ])
    expect(block("components: ['blocks/hero'],")).toEqual([
      "components/content-types/hero.type.ts:4 components: a type's template is the file of its name beside it",
    ])
    expect(block('colour: 1,')[0]).toStartWith(
      'components/content-types/hero.type.ts:4 colour: unknown key; expected one of key, name, description',
    )
  })

  test('what the model asks of a type is said where the file says it', () => {
    expect(
      said({
        'components/content-types/home.type.ts': `${IMPORTS}export const home = pageType({\n  icon: 'icon-home',\n  tabs: [\n    {\n      name: 'Content',\n      properties: {\n        title: { type: textstring, mandatory: 'yes' },\n      },\n    },\n  ],\n})\n`,
      }),
    ).toEqual([
      'components/content-types/home.type.ts:2 name: is required',
      'components/content-types/home.type.ts:8 tabs[0].properties.title.name: is required',
      'components/content-types/home.type.ts:8 tabs[0].properties.title.mandatory: expected true or false',
    ])
  })
})
