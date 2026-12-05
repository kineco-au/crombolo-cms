/**
 * Story 499: a template is typed from its type's file. What the compiler makes of
 * a typed template is in `typed-templates.types.tsx`, checked by `tsc`; here, the
 * commands, the generator and the rules around them.
 */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  BUILTIN_DATA_TYPES,
  blockScaffold,
  definedInTypeScript,
  generateTypes,
  loadSchemaDirectory,
  parseDefinition,
  type SchemaSet,
  viewScaffold,
} from '@crombolo/schema'
import { checkComponents } from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

setDefaultTimeout(120_000)

const HELPERS = readFileSync(join(ROOT, 'packages/crombolo/src/schema.ts'), 'utf8')

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    lib: ['ESNext', 'DOM'],
    target: 'ESNext',
    module: 'Preserve',
    moduleResolution: 'bundler',
    jsx: 'react-jsx',
    jsxImportSource: '@crombolo/crombolo',
    strict: true,
    allowImportingTsExtensions: true,
    noEmit: true,
    types: ['bun'],
  },
  include: ['components', 'schema'],
})

const BYLINE = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})
`

const BLOG_POST = `import { pageType, tags, textstring } from '@crombolo/crombolo/schema'
import { byline } from '../compositions/byline.type.ts'

export const blogPost = pageType({
  name: 'Blog post',
  allowAtRoot: true,
  compositions: [byline],
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true },
    tags: { type: tags, name: 'Tags' },
  },
})
`

const template = (reads: string) => `import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from './blogPost.type.ts'

export default function BlogPost({ model }: PageProps<typeof blogPost>) {
  const tags: string[] = model.value('tags') ?? []
  const author: string | undefined = model.value('author')
  return (
    <html lang="en">
      <body>
        <h1>{model.value('title')}</h1>
        <p>{tags.join(', ')}{author}</p>
        ${reads}
      </body>
    </html>
  )
}
`

const sites: LocalSite[] = []
afterAll(() => {
  for (const site of sites) rmSync(site.dir, { recursive: true, force: true })
})

function siteWith(files: Record<string, string>): LocalSite {
  const site = localSite('typed-templates')
  sites.push(site)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(site.dir, path)), { recursive: true })
    writeFileSync(join(site.dir, path), text)
  }
  return site
}

const typed = (reads = '') =>
  siteWith({
    'tsconfig.json': TSCONFIG,
    'components/compositions/byline.type.ts': BYLINE,
    'components/pages/blogPost.type.ts': BLOG_POST,
    'components/pages/blogPost.tsx': template(reads),
  })

describe('types check', () => {
  test('passes a template that reads what its type has, compositions included', () => {
    const run = cli(typed(), ['types', 'check', '--static'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(run.out).not.toContain('[types]')
  })

  test('fails one that reads a property its type has not got, naming the file and the line', () => {
    const run = cli(typed("<p>{model.value('subtitle')}</p>"), ['types', 'check', '--static'])
    expect(run.code, run.out + run.err).toBe(20)
    expect(run.out).toMatch(/\[types\]\s+components\/pages\/blogPost\.tsx\(12,\d+\)/)
    expect(run.out).toContain('"subtitle"')
  })

  test('says so where the site has no tsconfig.json, and passes', () => {
    const site = siteWith({
      'components/pages/blogPost.type.ts': BLOG_POST.replace(
        'compositions: [byline],\n  ',
        '',
      ).replace("import { byline } from '../compositions/byline.type.ts'\n", ''),
    })
    const run = cli(site, ['types', 'check', '--static'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(run.out).toContain('types were not checked: no tsconfig.json here')
  })
})

describe('a template and its type’s file', () => {
  test('the import is erased when the template is compiled', () => {
    const out = new Bun.Transpiler({ loader: 'tsx' }).transformSync(template(''))
    expect(out).not.toContain('blogPost.ts')
    const imports = new Bun.Transpiler({ loader: 'tsx' }).scanImports(template(''))
    expect(imports.filter((found) => found.path.startsWith('.'))).toEqual([])
  })

  test('the components check refuses a template that imports the definition itself', async () => {
    const site = typed()
    writeFileSync(
      join(site.dir, 'components/pages/blogPost.tsx'),
      "import { blogPost } from './blogPost.type.ts'\nexport default () => <p>{String(blogPost)}</p>\n",
    )
    const report = await checkComponents({
      componentsDir: site.config.componentsDir,
      siteDir: site.dir,
    })
    expect(report.problems.map((problem) => problem.message)).toContain(
      'imports "./blogPost.type.ts", a type\'s definition, which is read and never run: import its type alone, as `import type { … }`.',
    )
  })

  test('a new template beside a TypeScript type imports it; one for a TOML type does not', () => {
    const loaded = loadSchemaDirectory(typed().config.schemaDir)
    const type = loaded.set.contentTypes.find((t) => t.alias === 'blogPost')
    if (!type) throw new Error('blogPost did not load')
    const beside = viewScaffold(type, { beside: true })
    expect(beside).toContain("import type { blogPost } from './blogPost.type.ts'")
    expect(beside).toContain('PageProps<typeof blogPost>')
    expect(viewScaffold(type)).toContain('({ model }: PageProps)')
    expect(blockScaffold(type, { beside: true })).toContain('BlockProps<typeof blogPost>')
    expect(blockScaffold(type)).toContain("from '../../schema/content-types'")
  })

  test('`types new` on a site that keeps its types in TypeScript writes both, the template typed', () => {
    const site = typed()
    const run = cli(site, ['types', 'new', 'content-type', 'newsItem', '--name', 'News item'])
    expect(run.code, run.out + run.err).toBe(0)
    const view = readFileSync(join(site.dir, 'components/pages/newsItem.tsx'), 'utf8')
    expect(view).toContain("import type { newsItem } from './newsItem.type.ts'")
    expect(view).toContain('PageProps<typeof newsItem>')
    expect(cli(site, ['types', 'check', '--static']).code).toBe(0)
  })
})

describe('a data type’s value', () => {
  test('`dataType<Value>({ … })` is read, and only a data type takes one', () => {
    const read = parseDefinition(
      "import { dataType } from '@crombolo/crombolo/schema'\nexport const stars = dataType<Array<{ of: 1 | 2 }> | (() => string)>({ name: 'Stars', editor: 'Acme.Stars' })\n",
    )
    expect(read.helper).toBe('dataType')
    expect(read.argument.entries.map((entry) => entry.key)).toEqual(['name', 'editor'])
    expect(() =>
      parseDefinition("export const page = pageType<string>({ name: 'Page' })\n"),
    ).toThrow('`pageType` takes no type: only `dataType<Value>({ … })` does')
    expect(() => parseDefinition("export const stars = dataType<string({ name: 'S' })\n")).toThrow(
      'the type after `dataType` is not closed',
    )
  })

  const SHORT: Record<string, string> = {
    Media: 'Promise<MediaWithCrops | null>',
    MediaList: 'Promise<MediaWithCrops[]>',
    MenuItems:
      'BlockListValue<BlockItem & { content: PublishedElement; settings: PublishedElement | null }>',
  }
  const generated = (dataTypes: SchemaSet['dataTypes'], aliases: string[]) => {
    const set = {
      version: '1.0.0',
      languages: [],
      dataTypes,
      contentTypes: [
        {
          alias: 'x',
          name: 'X',
          isElement: false,
          compositions: [],
          allowChildren: [],
          tabs: [],
          properties: aliases.map((alias) => ({
            alias,
            name: alias,
            type: alias,
            mandatory: true,
          })),
        },
      ],
    } as unknown as SchemaSet
    return new Map(
      [...generateTypes(set).matchAll(/^ {2}"(\w+)": (.+)$/gm)]
        .filter((m) => m[1] !== 'x')
        .map((m) => [m[1], m[2]] as const),
    )
  }

  test('each built-in data type is declared with the value `generate` gives it', () => {
    const declared = new Map(
      [...HELPERS.matchAll(/^export const (\w+) = builtIn(?:<(.+?)(?:, '[\w.]+')?>)?\(\)$/gm)].map(
        (m) => [m[1], m[2] ? (SHORT[m[2]] ?? m[2]) : 'unknown'] as const,
      ),
    )
    const aliases = BUILTIN_DATA_TYPES.map((builtIn) => builtIn.alias)
    expect([...declared.keys()].sort()).toEqual([...aliases].sort())
    expect(Object.fromEntries(declared)).toEqual(Object.fromEntries(generated([], aliases)))
  })

  test('each editor’s value is the one `generate` gives a data type of it', () => {
    const table = HELPERS.slice(
      HELPERS.indexOf('export interface EditorValues {'),
      HELPERS.indexOf('/** The value a data type holds'),
    )
    const editors = [...table.matchAll(/^ {2}'([\w.]+)': (.+)$/gm)].map(
      (m) => [m[1] as string, m[2] as string] as const,
    )
    expect(editors.length).toBeGreaterThan(20)
    const dataTypes = editors.map(([editor], index) => ({
      alias: `d${index}`,
      name: editor,
      editor,
      config: {},
    })) as unknown as SchemaSet['dataTypes']
    const values = generated(
      dataTypes,
      dataTypes.map((d) => d.alias),
    )
    for (const [index, [editor, value]] of editors.entries())
      expect(`${editor}: ${values.get(`d${index}`)}`).toBe(`${editor}: ${value}`)
  })
})

describe('generate', () => {
  test('writes interfaces for the types still in TOML, and none for a TypeScript one', () => {
    const site = typed()
    mkdirSync(join(site.dir, 'schema/content-types'), { recursive: true })
    writeFileSync(
      join(site.dir, 'schema/content-types/legacy.toml'),
      '[content-type]\nalias = "legacy"\nname = "Legacy"\n\n[[property]]\nalias = "title"\nname = "Title"\ntype = "textstring"\n',
    )
    const loaded = loadSchemaDirectory(site.config.schemaDir)
    expect([...definedInTypeScript(loaded.files)].sort()).toEqual(['blogPost', 'byline'])

    const run = cli(site, ['generate'])
    expect(run.code, run.out + run.err).toBe(0)
    const written = readFileSync(join(site.dir, 'schema/content-types.d.ts'), 'utf8')
    expect(written).toContain('export interface Legacy {')
    expect(written).not.toContain('BlogPost')
    expect(written).not.toContain('Byline')
  })

  test('with no TOML type writes nothing and removes the file it wrote before', () => {
    const site = typed()
    const target = join(site.dir, 'schema/content-types.d.ts')
    writeFileSync(target, '// from before\n')
    const run = cli(site, ['generate'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(existsSync(target)).toBe(false)
  })

  test('--delivery still writes its types, TypeScript types included', () => {
    const site = typed()
    const out = join(site.dir, 'delivery.d.ts')
    const run = cli(site, ['generate', '--delivery', '--out', out])
    expect(run.code, run.out + run.err).toBe(0)
    expect(readFileSync(out, 'utf8')).toContain('BlogPost')
  })
})
