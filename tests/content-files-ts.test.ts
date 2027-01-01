/** Story 504: a site's content files written in TypeScript, read without being run. */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { NodeRepository } from '@crombolo/data'
import {
  definitionPlaces,
  followingContent,
  loadSchemaDirectory,
  readContentDefinition,
  renamedContentProperty,
} from '@crombolo/schema'
import {
  checkTypes,
  compileSeed,
  exportSeed,
  installBundleContent,
  MediaFileStore,
  readDictionaryFile,
  type SeedBuild,
  seedKey,
} from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

const TYPES: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/card.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const card = blockType({
  name: 'Card',
  allowInLibrary: true,
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`,
  'components/data-types/cardBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { card } from '../../components/content-types/card.type.ts'

export const cardBlocks = dataType({
  name: 'Card Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: card }],
})
`,
  'components/content-types/contentPage.type.ts': `import {
  contentPicker,
  imageMediaPicker,
  pageType,
  richtext,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { cardBlocks } from '../../components/data-types/cardBlocks.type.ts'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    body: { type: richtext, name: 'Body' },
    related: { type: contentPicker, name: 'Related' },
    hero: { type: imageMediaPicker, name: 'Hero' },
    featured: { type: trueFalse, name: 'Featured' },
    cards: { type: cardBlocks, name: 'Cards' },
  },
})
`,
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  'components/content-types/localised.tsx': 'export default () => <main />\n',
}

const MEDIA = { 'content/media/logos/mark.png': PIXEL }

const TS: Record<string, string | Buffer> = {
  'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { card } from '../../components/content-types/card.type.ts'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: 'Home',
  values: {
    title: 'Welcome',
    body: 'Read [about us](/home/about), or **not**.',
    hero: '/logos/mark.png',
    featured: true,
    cards: [{ type: card, values: { heading: 'One' } }],
  },
})
`,
  'content/pages/home/about.ts': `import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '../../../components/content-types/contentPage.type.ts'

// Comments are fine.
export default page(contentPage, {
  order: 2,
  published: false,
  values: { related: '/home', body: html\`<h2>Us</h2>\` },
})
`,
  'content/pages/bonjour.ts': `import { page } from '@crombolo/crombolo/content'
import { localised } from '../../components/content-types/localised.type.ts'

export default page(localised, {
  name: { 'en-US': 'Hello', 'fr-FR': 'Bonjour' },
  values: { 'en-US': { title: 'Hello' }, 'fr-FR': { title: 'Bonjour' } },
})
`,
  'content/library/hero-card.ts': `import { element } from '@crombolo/crombolo/content'
import { card } from '../../components/content-types/card.type.ts'

export default element(card, { values: { heading: 'The hero' } })
`,
  'content/media/logos/mark.png.ts': `import { media } from '@crombolo/crombolo/content'

export default media({ name: 'Mark', focalPoint: { left: 0.5, top: 0.25 } })
`,
  'content/dictionary.ts': `import { dictionary } from '@crombolo/crombolo/content'

export default dictionary({ Nav: { 'en-US': 'Navigation', 'Nav.Home': { 'en-US': 'Home' } } })
`,
  ...MEDIA,
}

function write(root: string, files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

const folder = (files: Record<string, string | Buffer>) => {
  const root = mkdtempSync(join(process.cwd(), 'output', 'content-ts-'))
  dirs.push(root)
  write(root, { ...TYPES, ...files })
  return root
}

async function served(root: string) {
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    },
  })
  open.push(h)
  return { h, build: await compileSeed(h.server.db, h.server.config) }
}

const built = async (files: Record<string, string | Buffer>) => (await served(folder(files))).build

const nodesOf = (b: SeedBuild) =>
  [...(b.set?.nodes ?? [])].sort((x, y) => x.key.localeCompare(y.key))

describe(`content files in TypeScript (${dialectUnderTest})`, () => {
  test('build the pages, Library, media and dictionary', async () => {
    const fromTs = await built(TS)
    expect(fromTs.findings).toEqual([])
    const nodes = nodesOf
    expect(nodes(fromTs).length).toBe(6)
    expect(fromTs.dictionary).toEqual([
      {
        name: 'Nav',
        translations: [{ isoCode: 'en-US', translation: 'Navigation' }],
        children: [
          {
            name: 'Nav.Home',
            translations: [{ isoCode: 'en-US', translation: 'Home' }],
            children: [],
          },
        ],
      },
    ])
    const about = nodes(fromTs).find((n) => n.key === seedKey('content/home/about'))
    expect(about?.values.find((v) => v.property === 'body')?.value).toEqual({
      markup: '<h2>Us</h2>',
      blocks: null,
    })
  })

  test('what is wrong is named with its file and line', async () => {
    const build = await built({
      'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  values: {
    title: 'Home',
    nope: 1,
    featured: 'yes',
  },
})
`,
      'content/pages/other.ts': `import { page } from '@crombolo/crombolo/content'
import { card } from '../../components/content-types/card.type.ts'

export default page(card, { name: 'Other' })
`,
      'content/pages/run.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: 'Run',
  values: { title: now() },
})
`,
    })
    const found = (code: string) => build.findings.filter((f) => f.code === code)
    expect(found('unknown-property')).toMatchObject([{ file: 'content/pages/home.ts', line: 7 }])
    expect(found('bad-value')).toMatchObject([{ file: 'content/pages/home.ts', line: 8 }])
    expect(found('syntax')).toEqual([
      {
        file: 'content/pages/other.ts',
        line: 4,
        code: 'syntax',
        message: '`card` is not a page type ../../components/content-types/card.type.ts exports',
      },
      {
        file: 'content/pages/run.ts',
        line: 6,
        code: 'syntax',
        message:
          'a call is not allowed: a value is a string, a number, true, false, null, a list, an object or an imported name',
      },
    ])
    expect(build.set).toBeUndefined()
  })
})

describe(`content export of a site whose types are in TypeScript (${dialectUnderTest})`, () => {
  test('writes TypeScript that builds the same content again', async () => {
    const source = await served(folder(TS))
    expect(source.build.findings).toEqual([])
    const dir = mkdtempSync(join(process.cwd(), 'output', 'content-ts-package-'))
    dirs.push(dir)
    writeSeedPackage(source.build, dir)
    await installBundleContent(source.h.server.db, source.h.server.config, {
      firstContent: true,
      bundle: dir,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
    })
    const elsewhere = folder({})
    const loaded = loadSchemaDirectory(join(elsewhere, 'schema'), {
      componentsDir: join(elsewhere, 'components'),
    })
    const pages = await new NodeRepository(source.h.server.db).children(
      -1,
      ObjectTypes.Document,
      0,
      100,
    )
    await exportSeed(source.h.server.db, elsewhere, {
      pages: pages.items,
      library: true,
      media: true,
      files: new MediaFileStore(source.h.server.config.mediaDir),
      typescript: definitionPlaces(loaded, {
        schemaDir: join(elsewhere, 'schema'),
        componentsDir: join(elsewhere, 'components'),
      }),
    })
    const read = (path: string) => readFileSync(join(elsewhere, path), 'utf8')
    expect(
      read('content/pages/home/about.ts'),
    ).toBe(`import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '../../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: 'About',
  order: 0,
  published: false,
  values: { body: html\`<h2>Us</h2>\`, related: '/home' },
})
`)
    expect(read('content/pages/home.ts')).toContain("{ type: card, key: '")
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else files.push(relative(elsewhere, path))
      }
    }
    walk(join(elsewhere, 'content'))
    expect(files.sort()).toEqual([
      'content/library/hero-card.ts',
      'content/media/logos/mark.png',
      'content/media/logos/mark.png.ts',
      'content/pages/hello.ts',
      'content/pages/home.ts',
      'content/pages/home/about.ts',
    ])

    const again = (await served(elsewhere)).build
    expect(again.findings).toEqual([])
    const shape = (b: SeedBuild) =>
      nodesOf(b).map((n) => [
        n.key,
        n.kind,
        n.parent,
        n.sortOrder,
        n.variants,
        [...n.values].sort((x, y) =>
          `${x.property}|${x.culture}`.localeCompare(`${y.property}|${y.culture}`),
        ),
      ])
    expect(shape(again)).toEqual(shape(source.build))
  })
})

describe('reading a content file', () => {
  const read = (source: string, kind: 'page' | 'folder' = 'page') =>
    readContentDefinition(join(process.cwd(), 'content/pages/x.ts'), source, kind)

  test('is never run, and holds one item', () => {
    expect(read('export default page(x, {})\nexport const y = 1\n').problems).toMatchObject([
      { line: 2 },
    ])
    expect(
      read("import { page } from '@crombolo/crombolo/content'\nexport default page({})\n").problems,
    ).toEqual([{ line: 2, message: 'an item names its type first: `page(type, { … })`' }])
    expect(
      read(
        "import { folder } from '@crombolo/crombolo/content'\nexport default folder({ name: 'A', type: 'b' })\n",
        'folder',
      ).problems,
    ).toEqual([{ line: 2, message: 'unknown key `type`; expected one of name, key, order' }])
  })

  test('the dictionary is checked, its problems named by line', () => {
    const file = readDictionaryFile(
      'content/dictionary.ts',
      "import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary({\n  Nav: { 'en-US': 'Navigation', bad: 1 },\n})\n",
    )
    expect(file.problems).toEqual([
      {
        path: ['Nav', 'bad'],
        message: '"bad" under "Nav" is neither a translation nor a child item',
      },
    ])
    expect(file.locate?.(['Nav', 'bad'])).toBe(4)
  })
})

describe('a rename', () => {
  test('follows a moved and renamed type into the content files that import it', () => {
    const root = folder(TS)
    const was = join(root, 'components/content-types/card.type.ts')
    const now = join(root, 'components/content-types/cards/tile.type.ts')
    const edits = followingContent(
      join(root, 'content'),
      { file: was, alias: 'card' },
      { file: now, alias: 'tile' },
    )
    expect(edits.map((e) => relative(root, e.file))).toEqual([
      'content/library/hero-card.ts',
      'content/pages/home.ts',
    ])
    expect(edits[1]?.next).toContain(
      "import { tile } from '../../components/content-types/cards/tile.type.ts'",
    )
    expect(edits[1]?.next).toContain("cards: [{ type: tile, values: { heading: 'One' } }]")
    expect(edits[0]?.next).toContain('export default element(tile, {')
  })

  test("renames a property in an item of its type, a language's values and a block's", () => {
    const source = `import { page } from '@crombolo/crombolo/content'
import { card } from '../../components/content-types/card.type.ts'
import { localised } from '../../components/content-types/localised.type.ts'

export default page(localised, {
  values: {
    'en-US': { title: 'Hello' },
    'title@production': 'Live',
    blocks: [{ type: card, values: { title: 'not this one' } }],
  },
})
`
    expect(
      renamedContentProperty(source, { type: 'localised', from: 'title', to: 'heading' }),
    ).toBe(
      source
        .replace("{ title: 'Hello' }", "{ heading: 'Hello' }")
        .replace("'title@production'", "'heading@production'"),
    )
    expect(renamedContentProperty(source, { type: 'card', from: 'title', to: 'label' })).toContain(
      "{ type: card, values: { label: 'not this one' } }",
    )
    expect(
      renamedContentProperty(source, { type: 'other', from: 'title', to: 'x' }),
    ).toBeUndefined()
  })
})

describe('types check', () => {
  const tsconfig = JSON.stringify({
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      jsxImportSource: '@crombolo/crombolo',
      strict: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ['bun'],
    },
  })

  test('leaves content files to the CMS, and compiles the rest', async () => {
    const wrong = `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, { values: { subtitle: 'x' } })
`
    const inContent = await checkTypes(
      folder({ 'tsconfig.json': tsconfig, 'content/pages/home.ts': wrong }),
    )
    expect(inContent).toEqual({ checked: true, problems: [] })
    const elsewhere = await checkTypes(
      folder({ 'tsconfig.json': tsconfig, 'drafts/pages/home.ts': wrong }),
    )
    expect(elsewhere.problems.join('\n')).toContain("'subtitle' does not exist")
  }, 120_000)

  test('leaves a folder with its own tsconfig, such as the app in web/, to that config', async () => {
    const wrong = 'const count: number = "three"\nexport default count\n'
    const app = await checkTypes(
      folder({ 'tsconfig.json': tsconfig, 'web/tsconfig.json': tsconfig, 'web/app.ts': wrong }),
    )
    expect(app).toEqual({ checked: true, problems: [] })
    const plain = await checkTypes(folder({ 'tsconfig.json': tsconfig, 'web/app.ts': wrong }))
    expect(plain.problems.join('\n')).toContain("not assignable to type 'number'")
  }, 120_000)

  test('leaves no config of its own behind: after a check, a check stopped, a process gone mid-check', async () => {
    const root = folder({ 'tsconfig.json': tsconfig })
    const configs = () => readdirSync(root).filter((name) => name.startsWith('.tsconfig.check-'))
    await checkTypes(root)
    expect(configs()).toEqual([])

    const stop = new AbortController()
    const stopped = checkTypes(root, { signal: stop.signal })
    expect(configs()).toHaveLength(1)
    stop.abort()
    expect(configs()).toEqual([])
    await stopped

    const exits = Bun.spawnSync(
      [
        'bun',
        '-e',
        `import { checkTypes } from '@crombolo/server'
void checkTypes(${JSON.stringify(root)})
process.exit(0)`,
      ],
      { cwd: process.cwd() },
    )
    expect(exits.exitCode, exits.stderr.toString()).toBe(0)
    expect(configs()).toEqual([])

    writeFileSync(join(root, '.tsconfig.check-2147483646-left.json'), '{}')
    writeFileSync(join(root, '.tsconfig.check-0a1b2c3d.json'), '{}')
    await checkTypes(root)
    expect(configs()).toEqual([])
  }, 120_000)
})
