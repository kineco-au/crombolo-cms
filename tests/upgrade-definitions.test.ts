/**
 * Story 507: `crombolo upgrade definitions` converts a 0.92 site to TypeScript: types
 * beside their templates, each template typed from its type, set-up, forms, workflows
 * and content, the schema unchanged; and says first what a person should look at.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { installDatabase, loadConfig, syncSchemaDirectory, watchSchema } from '@crombolo/server'
import {
  applyConversion,
  carryComments,
  contentData,
  movedImports,
  planConversion,
  takeTemplateLines,
  typedTemplate,
} from '../packages/cli/src/support/upgrade-definitions.ts'
import { freshDb } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const type = (alias: string, extra: string, properties = ['title']) =>
  `[content-type]\nalias = "${alias}"\nname = "${alias}"\nicon = "icon-document"\n${extra}\n${properties
    .map((p) => `[[property]]\nalias = "${p}"\nname = "${p}"\ntype = "textstring"\n`)
    .join('\n')}`

const PAGE = (body: string, imports = '') =>
  `import type { PageProps } from '@crombolo/crombolo'\n${imports}\nexport default function Page({ model }: PageProps) {\n  return <html><body>${body}</body></html>\n}\n`

/** A site as 0.92 left it: template lines in its types, templates by component name. */
const OLD_SITE: Record<string, string> = {
  'schema/schema.toml': '[schema]\nversion = "1.0.0"\n',
  'schema/languages.toml':
    '[[language]]\niso = "en-US"\nname = "English (United States)"\ndefault = true\nmandatory = true\n',
  'schema/content-types/home-page.toml': `# The page at the root of the site.
${type(
  'homePage',
  'allow-at-root = true\nallow-children = ["article", "news"]\ncompositions = ["pageMeta"]\ncomponents = [\n  "pages/homePage",\n  "pages/homeAlt",\n  "pages/homeThird",\n]\ndefault-component = "pages/homePage"',
  [],
)}
# What the page is called, in its header.
[[property]]
alias = "heading"
name = "Heading"
type = "textstring"
`,
  'schema/content-types/page-meta.toml': type('pageMeta', '', ['metaTitle']),
  'schema/content-types/article.toml': type(
    'article',
    'components = ["shared/listing"]\ndefault-component = "shared/listing"',
  ),
  'schema/content-types/news.toml': type(
    'news',
    'components = ["shared/listing"]\ndefault-component = "shared/listing"',
  ),
  'schema/content-types/faq.toml': type(
    'faq',
    'components = ["pages/faq"]\ndefault-component = "pages/faq"',
  ),
  'schema/user-groups/editors.toml':
    '[user-group]\nalias = "editors"\nname = "Editors"\nsections = ["content"]\npermissions = ["Umb.Document.Read"]\nlanguages = "all"\n',
  'schema/workflows/sign-off.toml': `[workflow]
alias = "signOff"
name = "Sign-off"
applies-to = { branches = [], content-types = ["article"] }
publishers-may-skip = false
on-edit = "approve-latest"
self-approval = "refused"
comments = "on-send-back"
unpublish = true
on-change = "restart"

[[stage]]
alias = "edit"
name = "Editor"
approvers = ["editors"]
required = "one"
next = []
send-back = "editor"
`,
  'components/shared/layout.tsx':
    'export const Layout = ({ children }: { children?: unknown }) => <main>{children as never}</main>\n',
  'components/pages/homePage.tsx': PAGE(
    "<Layout><h1>{model.text('heading')}</h1></Layout>",
    "import { Layout } from '../shared/layout.tsx'\n",
  ),
  'components/pages/homeAlt.tsx': PAGE('<p>alt</p>'),
  'components/pages/homeThird.tsx': PAGE('<p>third</p>'),
  'components/pages/faq.tsx': PAGE("<p>{model.text('nope')}</p>"),
  'components/shared/listing.tsx': PAGE("<h1>{model.text('title')}</h1>"),
  'domains.toml': `# Spanish at /es.
[[domain]]
node = "/"
host = "/es"
culture = "en-US"
`,
  'content/pages/home.toml': `# The home page, as the site starts.
type = "homePage"
key = "5d1e8a0b-0507-4a00-9000-000000000001"
name = "Home"

[values]
heading = "Welcome"
`,
}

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

function oldSite() {
  const local = localSite('upgrade-definitions')
  made.push(local.dir)
  rmSync(join(local.dir, 'schema', 'schema.ts'))
  for (const [path, text] of Object.entries({ ...OLD_SITE, 'tsconfig.json': TSCONFIG })) {
    mkdirSync(dirname(join(local.dir, path)), { recursive: true })
    writeFileSync(join(local.dir, path), text)
  }
  const dirs = {
    siteDir: local.dir,
    schemaDir: join(local.dir, 'schema'),
    componentsDir: join(local.dir, 'components'),
  }
  return { local, dirs, at: (path: string) => join(local.dir, path) }
}

const tomlIn = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).filter(
    (f) => f.endsWith('.toml') && !f.includes('node_modules'),
  )

describe('what the converter reads and edits (story 507)', () => {
  test('a type file’s template lines are taken off, a list over several lines included', () => {
    const taken = takeTemplateLines(OLD_SITE['schema/content-types/home-page.toml'] as string)
    expect(taken.lines).toEqual({
      components: ['pages/homePage', 'pages/homeAlt', 'pages/homeThird'],
      defaultComponent: 'pages/homePage',
    })
    expect(taken.text).not.toContain('components')
    expect(taken.text).toContain('compositions = ["pageMeta"]')
    expect(takeTemplateLines('[content-type]\nalias = "x"\n')).toEqual({
      text: '[content-type]\nalias = "x"\n',
    })
  })

  test('a template is typed from the type beside it, a generated interface dropped', () => {
    expect(typedTemplate(PAGE('<p/>'), 'homePage', 'page')).toContain(
      "import type { homePage } from './homePage.type.ts'",
    )
    expect(typedTemplate(PAGE('<p/>'), 'homePage', 'page')).toContain(
      '({ model }: PageProps<typeof homePage>)',
    )
    const generated = `import type { BlockProps } from '@crombolo/crombolo'\nimport type { Highlight } from '../../schema/content-types'\n\nexport default function H({ content }: BlockProps<Highlight>) {\n  return <p />\n}\n`
    const typed = typedTemplate(generated, 'highlight', 'block') as string
    expect(typed).toContain('BlockProps<typeof highlight>')
    expect(typed).not.toContain('Highlight }')
    // A name the template already uses is imported under another.
    const clash = PAGE('<p>{homePage}</p>', "const homePage = 'x'\n")
    expect(typedTemplate(clash, 'homePage', 'page')).toContain(
      "import type { homePage as homePageType } from './homePage.type.ts'",
    )
    expect(typedTemplate('export default () => <p />\n', 'x', 'page')).toBeUndefined()
  })

  test('a moved template’s relative imports are written from where it goes', () => {
    expect(
      movedImports(
        "import { Layout } from '../shared/layout.tsx'\nimport x from '@crombolo/crombolo'\n",
        '/s/components/pages/a.tsx',
        '/s/components/content-types/blog/a.tsx',
      ),
    ).toBe("import { Layout } from '../../shared/layout.tsx'\nimport x from '@crombolo/crombolo'\n")
  })

  test('comments go above the export and above a property’s entry', () => {
    const carried = carryComments(
      '# Top.\n[content-type]\nalias = "a"\n\n# Its heading.\n[[property]]\nalias = "heading"\n# Lost.\nname = "Heading"\n',
      "import { pageType } from 'x'\n\nexport const a = pageType({\n  properties: {\n    heading: { name: 'Heading' },\n  },\n})\n",
    )
    expect(carried.text).toContain('// Top.\nexport const a')
    expect(carried.text).toContain('    // Its heading.\n    heading: {')
    expect(carried.left).toBe(true)

    // An entry printed on one line is opened, so its comment has a place.
    const inline = carryComments(
      '[content-type]\nalias = "a"\n# Its heading.\n[[property]]\nalias = "heading"\n',
      "export const a = pageType({\n  properties: { heading: { name: 'Heading' } },\n})\n",
    )
    expect(inline.text).toContain(
      "  properties: {\n    // Its heading.\n    heading: { name: 'Heading' },\n  },",
    )
    expect(inline.left).toBe(false)
  })
})

describe('content as its TypeScript holds it (story 507)', () => {
  test('a TOML date is its ISO text, and a media file’s own key a value', () => {
    const page = Bun.TOML.parse(
      'type = "x"\n[values]\nwhen = 2025-08-14\nat = 2025-08-14T10:00:00Z\n',
    )
    expect(contentData('page', page as Record<string, unknown>)).toEqual({
      type: 'x',
      values: { when: '2025-08-14', at: '2025-08-14T10:00:00Z' },
    })
    expect(contentData('media', { name: 'A', altText: 'Alt', values: { caption: 'C' } })).toEqual({
      name: 'A',
      values: { caption: 'C', altText: 'Alt' },
    })
  })
})

describe('a 0.92 site converted (story 507)', () => {
  test('reports first: a type with several templates, the pages on another, a shared template', () => {
    const { dirs } = oldSite()
    const plan = planConversion(dirs, {
      read: true,
      templates: [
        { name: 'Spring', type: 'homePage', template: 'pages/homeAlt' },
        { name: 'Home', type: 'homePage', template: 'pages/homePage' },
      ],
    })
    expect(plan.report.severalTemplates).toEqual([
      { type: 'homePage', kept: 'pages/homePage', others: ['pages/homeAlt', 'pages/homeThird'] },
    ])
    expect(plan.report.pages).toEqual([
      { name: 'Spring', type: 'homePage', template: 'pages/homeAlt' },
    ])
    expect(plan.report.sharedTemplates).toEqual([
      { file: 'components/shared/listing.tsx', types: ['article', 'news'] },
    ])
    expect(plan.hash.before).toBe(plan.hash.after)
    // Planning writes nothing.
    expect(existsSync(join(dirs.schemaDir, 'schema.ts'))).toBe(false)
  })

  test('a type called as a content file’s helper is refused, named, with nothing written', () => {
    const { dirs, at } = oldSite()
    const faq = at('schema/content-types/faq.toml')
    writeFileSync(faq, readFileSync(faq, 'utf8').replace('alias = "faq"', 'alias = "page"'))
    expect(() => planConversion(dirs)).toThrow('"page" is a name content files use')
    expect(existsSync(at('schema/schema.toml'))).toBe(true)
  })

  test('the command converts it whole, the schema unchanged, and names the template that fails', () => {
    const { local, dirs, at } = oldSite()
    const before = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(before.problems.length).toBeGreaterThan(0)

    const dry = cli(local, ['upgrade', 'definitions', '--dry-run'])
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain('homePage: kept pages/homePage')
    expect(dry.out).toContain('could not be read')
    expect(existsSync(at('schema/schema.toml'))).toBe(true)

    const run = cli(local, ['upgrade', 'definitions'])
    expect(run.out).toContain('faq.tsx')
    const after = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(after.problems).toEqual([])
    expect(after.set.contentTypes.map((t) => t.alias).sort()).toEqual([
      'article',
      'faq',
      'homePage',
      'news',
      'pageMeta',
    ])
    expect(tomlIn(local.dir)).toEqual([])
    expect(existsSync(at('schema/content-types'))).toBe(false)

    const home = readFileSync(at('components/content-types/homePage.type.ts'), 'utf8')
    expect(home).toContain('// The page at the root of the site.\nexport const homePage')
    expect(home).toContain('// What the page is called, in its header.')
    expect(readFileSync(at('components/content-types/homePage.tsx'), 'utf8')).toContain(
      'PageProps<typeof homePage>',
    )
    expect(existsSync(at('components/content-types/pageMeta.type.ts'))).toBe(true)
    expect(readFileSync(at('components/shared/homeAlt.tsx'), 'utf8')).toBe(
      OLD_SITE['components/pages/homeAlt.tsx'] as string,
    )
    expect(readFileSync(at('components/content-types/article.tsx'), 'utf8')).toContain(
      "export { default } from '../shared/listing.tsx'",
    )
    expect(existsSync(at('components/workflows/signOff.ts'))).toBe(true)
    expect(existsSync(at('schema/workflows'))).toBe(false)
    expect(readFileSync(at('domains.ts'), 'utf8')).toContain('// Spanish at /es.')
    expect(readFileSync(at('content/pages/home.ts'), 'utf8')).toContain(
      '// The home page, as the site starts.',
    )

    const again = cli(local, ['upgrade', 'definitions'])
    expect(again.out, again.err).toContain('Nothing to convert')
  }, 180_000)
})

describe('a site in TypeScript, in development (story 507)', () => {
  test('a type changed beside its template is synced, as a TOML file was', async () => {
    const { dirs, at } = oldSite()
    applyConversion(planConversion(dirs))
    const db = await freshDb()
    const config = loadConfig({
      schemaDir: dirs.schemaDir,
      componentsDir: dirs.componentsDir,
      development: true,
    })
    await installDatabase(db, config)
    await syncSchemaDirectory(db, config, { nodeId: 'test', revision: '0' })
    const reports: string[] = []
    const watcher = watchSchema(db, config, { nodeId: 'test', revision: '0' }, (report) =>
      reports.push(report.action),
    )
    try {
      const file = at('components/content-types/faq.type.ts')
      writeFileSync(file, readFileSync(file, 'utf8').replace("name: 'faq'", "name: 'Questions'"))
      for (let tries = 0; reports.length === 0 && tries < 100; tries++) await Bun.sleep(20)
      expect(reports.length).toBeGreaterThan(0)
      const faq = await new ContentTypeRepository(db).byAlias('faq')
      expect(faq?.name).toBe('Questions')
    } finally {
      watcher?.close()
      await db.close()
    }
  }, 30_000)
})
