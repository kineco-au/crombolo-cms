/**
 * Story 163: a site's starting content as seed files — compiled against the
 * site's schema into the bundle format, and applied through the import.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  DictionaryRepository,
  DocumentRepository,
  NodeRepository,
  resolveNodeRef,
} from '@crombolo/data'
import { definitionPlaces, loadSchemaDirectory } from '@crombolo/schema'
import {
  buildBundleFromDirectory,
  compileSeed,
  dictionaryKey,
  exportSeed,
  installBundleContent,
  MediaFileStore,
  pickKey,
  type SeedBuild,
  seedKey,
} from '@crombolo/server'
import type { BundleNode } from '@crombolo/transfer'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'
import { formFiles } from './support/site-forms.ts'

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

const CARD_KEY = '7c2e9a14-5b3d-4f61-8e27-1a9d4c6b2e01'
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

const SCHEMA: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/data-types/cardPicker.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const cardPicker = dataType({
  name: 'Card Picker',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
  config: { allowedContentTypes: ['card'] },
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
  'components/content-types/card.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const card = blockType({
  key: '${CARD_KEY}',
  name: 'Card',
  allowInLibrary: true,
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`,
  'components/content-types/contentPage.type.ts': `import {
  contentPicker,
  datePicker,
  imageMediaPicker,
  multiUrlPicker,
  numeric,
  pageType,
  richtext,
  tags,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { cardBlocks } from '../../components/data-types/cardBlocks.type.ts'
import { cardPicker } from '../../components/data-types/cardPicker.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    body: { type: richtext, name: 'Body' },
    related: { type: contentPicker, name: 'Related' },
    hero: { type: imageMediaPicker, name: 'Hero' },
    keywords: { type: tags, name: 'Keywords' },
    featured: { type: trueFalse, name: 'Featured' },
    rank: { type: numeric, name: 'Rank' },
    launched: { type: datePicker, name: 'Launched' },
    links: { type: multiUrlPicker, name: 'Links' },
    card: { type: cardPicker, name: 'Card' },
    cards: { type: cardBlocks, name: 'Cards' },
  },
})
`,
  'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
}

const TYPE_FILES: Record<string, string> = {
  contentPage: 'components/content-types/contentPage.type.ts',
  gridPage: 'components/content-types/gridPage.type.ts',
  cardSettings: 'components/content-types/cardSettings.type.ts',
  localised: 'components/content-types/localised.type.ts',
  contactPage: 'components/content-types/contactPage.type.ts',
  card: 'components/content-types/card.type.ts',
  formBlock: 'components/content-types/formBlock.type.ts',
}

/** A page (`content/`) or Library element (`library/`) file, by its path under `content/` as the fixtures name it. */
function item(path: string, type: string, body: string, also: string[] = []): string {
  const helper = path.startsWith('library/') ? 'element' : 'page'
  const up = '../'.repeat(path.split('/').length)
  const imports = [...new Set([type, ...also])]
    .sort()
    .map((name) => `import { ${name} } from '${up}${TYPE_FILES[name]}'\n`)
    .join('')
  return `import { ${helper} } from '@crombolo/crombolo/content'\n${imports}\nexport default ${helper}(${type}, ${body})\n`
}

const SEED: Record<string, string | Buffer> = {
  'content/home.ts': item(
    'content/home.ts',
    'contentPage',
    `{
  name: 'Home',
  values: {
    title: 'Welcome',
    body: 'Read [about us](/home/about), or **not**.',
    keywords: ['whisky', 'harbour'],
    featured: true,
    rank: 3,
    launched: '2024-12-05',
    hero: '/logos/mark.png',
    links: ['/home/about', { url: 'https://example.com', name: 'Example' }],
    card: 'hero-card',
    cards: [{ type: card, values: { heading: 'One' } }],
  },
}`,
    ['card'],
  ),
  'content/home/about.ts': item(
    'content/home/about.ts',
    'contentPage',
    `{ order: 2, values: { title: 'About us', related: '/home' } }`,
  ),
  'content/home/contact.ts': item(
    'content/home/contact.ts',
    'contentPage',
    '{ order: 1, published: false }',
  ),
  'content/bonjour.ts': item(
    'content/bonjour.ts',
    'localised',
    `{
  name: { 'en-US': 'Hello', 'fr-FR': 'Bonjour' },
  values: { 'en-US': { title: 'Hello' }, 'fr-FR': { title: 'Bonjour' } },
}`,
  ),
  'library/hero-card.ts': item(
    'library/hero-card.ts',
    'card',
    `{ values: { heading: 'The hero' } }`,
  ),
  'media/logos/mark.png': PIXEL,
  'media/logos/mark.png.ts': `import { media } from '@crombolo/crombolo/content'

export default media({ name: 'Mark', focalPoint: { left: 0.5, top: 0.25 } })
`,
}

function write(root: string, files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

/** Where an export writes TypeScript: the site's types written into `dir`, as a second site holds them. */
function typescriptIn(dir: string, schema: Record<string, string> = {}) {
  write(dir, { ...SCHEMA, ...schema })
  const loaded = loadSchemaDirectory(join(dir, 'schema'), {
    componentsDir: join(dir, 'components'),
  })
  return definitionPlaces(loaded, {
    schemaDir: join(dir, 'schema'),
    componentsDir: join(dir, 'components'),
  })
}

async function site(
  seed: Record<string, string | Buffer> = SEED,
  schema: Record<string, string> = {},
) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'seed-'))
  dirs.push(root)
  write(root, { ...SCHEMA, ...schema })
  // Pages are `content/` in the fixtures, as their keys are derived; their folder is `pages/`.
  write(
    join(root, 'content'),
    Object.fromEntries(
      Object.entries(seed).map(([path, bytes]) => [path.replace(/^content\//, 'pages/'), bytes]),
    ),
  )
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    },
  })
  open.push(h)
  const docs = new DocumentRepository(h.server.db, { nodeState: h.server.schema.nodeState })
  const compile = () => compileSeed(h.server.db, h.server.config)
  const apply = async (build: SeedBuild, options: Record<string, unknown> = {}) => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'seed-package-'))
    dirs.push(dir)
    writeSeedPackage(build, dir)
    return installBundleContent(h.server.db, h.server.config, {
      bundle: dir,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      firstContent: true,
      ...options,
    })
  }
  const value = async (key: string, alias: string, culture: string | null = null) =>
    (await docs.byKey(key))?.values.find((v) => v.alias === alias && v.culture === culture)?.value
  return { h, root, docs, compile, apply, value }
}

const nodeAt = (build: SeedBuild, path: string) =>
  build.set?.nodes.find((n) => n.key === seedKey(path)) as BundleNode
const stored = (node: BundleNode, alias: string, culture: string | null = null) =>
  node.values.find((v) => v.property === alias && v.culture === culture)?.value

describe(`compiling a seed (${dialectUnderTest})`, () => {
  test('every shorthand becomes its editor’s stored shape', async () => {
    const { compile } = await site()
    const build = await compile()
    expect(build.findings).toEqual([])
    const home = nodeAt(build, 'content/home')
    const about = seedKey('content/home/about')
    const mark = seedKey('media/logos/mark.png')
    expect(stored(home, 'title')).toBe('Welcome')
    expect((stored(home, 'body') as { markup: string }).markup).toContain(
      `href="/{localLink:${about}}"`,
    )
    expect((stored(home, 'body') as { markup: string }).markup).toContain('<strong>not</strong>')
    expect(stored(home, 'keywords')).toEqual(['whisky', 'harbour'])
    expect(stored(home, 'featured')).toBe(true)
    expect(stored(home, 'rank')).toBe(3)
    expect(stored(home, 'launched')).toBe('2024-12-05 00:00:00')
    expect(stored(home, 'hero')).toEqual([
      {
        key: pickKey(mark),
        mediaKey: mark,
        mediaTypeAlias: 'Image',
        crops: [],
        focalPoint: null,
      },
    ])
    expect(stored(home, 'links')).toEqual([
      { unique: about, type: 'document', name: '', target: null },
      { unique: null, type: 'external', name: 'Example', target: null, url: 'https://example.com' },
    ])
    expect(stored(home, 'card')).toEqual([seedKey('library/hero-card')])
    const cards = stored(home, 'cards') as {
      layout: Record<string, Array<{ contentKey: string }>>
      contentData: Array<{ key: string; contentTypeKey: string; values: unknown[] }>
    }
    expect(cards.layout['Umbraco.BlockList']?.[0]?.contentKey).toBe(
      cards.contentData[0]?.key as string,
    )
    expect(cards.contentData[0]).toMatchObject({
      contentTypeKey: CARD_KEY,
      values: [{ alias: 'heading', value: 'One' }],
    })
    expect(stored(nodeAt(build, 'content/home/about'), 'related')).toBe(
      `umb://document/${seedKey('content/home').replaceAll('-', '')}`,
    )
  })

  test('cultures, order, publish state, and media with its sidecar', async () => {
    const { compile } = await site()
    const build = await compile()
    const bonjour = nodeAt(build, 'content/bonjour')
    expect(bonjour.variants.map((v) => [v.culture, v.name])).toEqual([
      ['en-US', 'Hello'],
      ['fr-FR', 'Bonjour'],
    ])
    expect(stored(bonjour, 'title', 'fr-FR')).toBe('Bonjour')
    expect(nodeAt(build, 'content/home/contact').sortOrder).toBe(0)
    expect(nodeAt(build, 'content/home/about').sortOrder).toBe(1)
    expect(nodeAt(build, 'content/home/contact').variants[0]?.published).toBe(false)

    const mark = nodeAt(build, 'media/logos/mark.png')
    const folder = nodeAt(build, 'media/logos')
    expect(mark.parent).toBe(folder.key)
    expect(mark.variants[0]?.name).toBe('Mark')
    expect(stored(mark, 'umbracoFile')).toMatchObject({
      src: `/media/${mark.key.replaceAll('-', '').slice(0, 8)}/mark.png`,
      focalPoint: { left: 0.5, top: 0.25 },
    })
    expect(stored(mark, 'umbracoWidth')).toBe(1)
    expect(build.blobs.get(`${mark.key.replaceAll('-', '').slice(0, 8)}/mark.png`)?.size).toBe(
      PIXEL.length,
    )
  })

  test('what is wrong is named with its file and line', async () => {
    const { compile } = await site({
      'content/home.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  values: {
    title: 'Home',
    nope: 1,
    rank: 'three',
    related: '/nowhere',
  },
})
`,
      'content/home/loose.ts': item('content/home/loose.ts', 'localised', '{}'),
      'content/twin.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  key: '${seedKey('content/home')}',
})
`,
      'content/greek.ts': `import { page } from '@crombolo/crombolo/content'
import { localised } from '../../components/content-types/localised.type.ts'

export default page(localised, {
  values: { 'el-GR': { title: 'Γεια' } },
})
`,
      'content/broken.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, { name: })
`,
    })
    const build = await compile()
    const found = (code: string) => build.findings.find((f) => f.code === code)
    expect(found('unknown-property')).toMatchObject({ file: 'content/pages/home.ts', line: 7 })
    expect(found('bad-value')).toMatchObject({ line: 8 })
    expect(found('bad-value')?.message).toContain('rank')
    expect(build.findings.some((f) => f.message.includes('"/nowhere" is not a page'))).toBe(true)
    expect(found('not-allowed-here')?.message).toBe(`"Localised" isn't allowed under "Page"`)
    expect(found('duplicate-key')).toMatchObject({ file: 'content/pages/twin.ts', line: 5 })
    expect(found('language-missing')).toMatchObject({ file: 'content/pages/greek.ts', line: 5 })
    expect(found('syntax')).toMatchObject({ file: 'content/pages/broken.ts', line: 4 })
    expect(build.set).toBeUndefined()
  })
})

const FORM_KEY = '5d1c2b0a-1111-4c2e-9a3b-7e6f5d4c3b2a'
const FORMS_SCHEMA: Record<string, string> = {
  ...formFiles('contact', {
    key: FORM_KEY,
    name: 'Contact',
    fields: [['name', 'textstring', 'Name']],
  }),
  'components/content-types/formBlock.type.ts': `import { blockType, formPicker } from '@crombolo/crombolo/schema'

export const formBlock = blockType({
  name: 'Form block',
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
  'components/content-types/contactPage.type.ts': `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contactPage = pageType({
  name: 'Contact Page',
  allowAtRoot: true,
  properties: { enquiryForm: { type: formPicker, name: 'Form' } },
})
`,
}
const LIBRARY_SEED: Record<string, string> = {
  'library/forms/sales.ts': item(
    'library/forms/sales.ts',
    'formBlock',
    `{ name: 'Contact – Sales', values: { form: 'contact' } }`,
  ),
  'library/forms/nested/blurb.ts': item(
    'library/forms/nested/blurb.ts',
    'card',
    `{ values: { heading: 'Nested' } }`,
  ),
  'library/top.ts': item('library/top.ts', 'card', `{ values: { heading: 'At the top' } }`),
  'content/contact.ts': item(
    'content/contact.ts',
    'contactPage',
    `{ values: { enquiryForm: 'forms/sales' } }`,
  ),
  'content/own.ts': item('content/own.ts', 'contactPage', `{ values: { enquiryForm: 'contact' } }`),
}

describe(`the Library in content files (${dialectUnderTest})`, () => {
  test('folders become Library folders, nested, with their elements', async () => {
    const { compile } = await site(LIBRARY_SEED, FORMS_SCHEMA)
    const build = await compile()
    expect(build.findings).toEqual([])
    const forms = nodeAt(build, 'library/forms')
    const nested = nodeAt(build, 'library/forms/nested')
    expect([forms.kind, forms.parent, forms.variants[0]?.name]).toEqual([
      'element-folder',
      null,
      'Forms',
    ])
    expect([nested.kind, nested.parent]).toEqual(['element-folder', forms.key])
    expect(nodeAt(build, 'library/forms/sales').parent).toBe(forms.key)
    expect(nodeAt(build, 'library/forms/nested/blurb').parent).toBe(nested.key)
    expect(nodeAt(build, 'library/top').parent).toBeNull()
  })

  test('a Form picker takes the path of a Library element that shows a form, or a form’s alias', async () => {
    const { compile } = await site(LIBRARY_SEED, FORMS_SCHEMA)
    const build = await compile()
    expect(stored(nodeAt(build, 'content/contact'), 'enquiryForm')).toBe(
      seedKey('library/forms/sales'),
    )
    expect(stored(nodeAt(build, 'content/own'), 'enquiryForm')).toBe(FORM_KEY)
  })

  test('a path whose element shows no form is named, by file and line', async () => {
    const { compile } = await site(
      {
        ...LIBRARY_SEED,
        'content/wrong.ts': `import { page } from '@crombolo/crombolo/content'
import { contactPage } from '../../components/content-types/contactPage.type.ts'

export default page(contactPage, {
  values: { enquiryForm: 'top' },
})
`,
      },
      FORMS_SCHEMA,
    )
    const build = await compile()
    expect(build.findings).toEqual([
      expect.objectContaining({
        file: 'content/pages/wrong.ts',
        line: 5,
        code: 'bad-value',
        message: expect.stringContaining(
          '"top" is not a form, or a Library element that shows one',
        ),
      }),
    ])
  })

  test('export and apply round-trip with no changes', async () => {
    const source = await site(LIBRARY_SEED, FORMS_SCHEMA)
    const first = await source.compile()
    await source.apply(first, { publish: true })
    const pages = await new NodeRepository(source.h.server.db).children(
      -1,
      ObjectTypes.Document,
      0,
      100,
    )
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-library-'))
    dirs.push(elsewhere)
    await exportSeed(source.h.server.db, elsewhere, {
      pages: pages.items,
      library: true,
      typescript: typescriptIn(elsewhere, FORMS_SCHEMA),
    })
    const files: Record<string, string> = {}
    const walk = (dir: string, prefix: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path, `${prefix}${name}/`)
        else files[`${prefix}${name}`.replace(/^pages\//, 'content/')] = readFileSync(path, 'utf8')
      }
    }
    walk(join(elsewhere, 'content'), '')
    expect(Object.keys(files)).toContain('library/forms/nested/blurb.ts')
    // Named after the element, as every exported file is, and keeping its key.
    expect(files['content/contact.ts']).toContain("enquiryForm: 'forms/contact-sales'")
    const sales = files['library/forms/contact-sales.ts'] as string
    expect(sales).toContain('element(formBlock, {')
    expect(sales).toContain("name: 'Contact – Sales'")

    const again = await (await site(files, FORMS_SCHEMA)).compile()
    expect(again.findings).toEqual([])
    const shape = (build: SeedBuild) =>
      (build.set?.nodes ?? [])
        .map((n) => [n.key, n.kind, n.parent, n.variants[0]?.name, JSON.stringify(n.values)])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    expect(shape(again)).toEqual(shape(first))
  })
})

describe(`an export of what is live (${dialectUnderTest})`, () => {
  const homeKey = seedKey('content/home')
  const helloKey = seedKey('content/bonjour')
  const cardKey = seedKey('library/hero-card')

  /** A site's pages and Library as files, and what the export said it left out. */
  const exported = async (source: Awaited<ReturnType<typeof site>>) => {
    const pages = await new NodeRepository(source.h.server.db).children(
      -1,
      ObjectTypes.Document,
      0,
      100,
    )
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-live-'))
    dirs.push(elsewhere)
    const { written, leftOut } = await exportSeed(source.h.server.db, elsewhere, {
      pages: pages.items,
      library: true,
      typescript: typescriptIn(elsewhere),
    })
    const files = Object.fromEntries(
      written.map((path) => [
        path.replace(/^content\/(pages\/)?/, (_, page) => (page ? 'content/' : '')),
        readFileSync(join(elsewhere, path), 'utf8'),
      ]),
    )
    return { files, leftOut }
  }

  /** Saves new values and a name over an item, publishing nothing. */
  const edit = async (
    docs: DocumentRepository,
    key: string,
    name: (culture: string | null) => string,
    alias: string,
  ) => {
    const now = await docs.byKey(key)
    if (!now) throw new Error(`no ${key}`)
    await docs.update({
      key,
      contentTypeKey: now.contentTypeKey,
      parentKey: null,
      variants: now.variants.map((v) => ({
        culture: v.culture,
        segment: null,
        name: name(v.culture),
      })),
      values: now.values.map((v) => ({
        alias: v.alias,
        culture: v.culture,
        segment: v.segment,
        value: v.alias === alias ? 'Not published' : v.value,
      })),
      userId: -1,
    })
  }

  test('leaves out edits not yet published, and names the file they were left out of', async () => {
    const source = await site()
    await source.apply(await source.compile(), { publish: true })
    const library = new DocumentRepository(source.h.server.db, {
      nodeState: source.h.server.schema.nodeState,
      kind: 'element',
    })
    await edit(source.docs, homeKey, () => 'Not yet', 'title')
    await edit(library, cardKey, () => 'Hero card', 'heading')

    const { files, leftOut } = await exported(source)
    expect(leftOut.sort()).toEqual(['content/library/hero-card.ts', 'content/pages/not-yet.ts'])
    const home = files['content/not-yet.ts'] as string
    expect(home).toContain("name: 'Home'")
    expect(home).toContain("title: 'Welcome'")
    expect(home).not.toContain('published:')
    expect(Object.values(files).join('')).not.toContain('Not published')
    // One never published is as last saved, and says so.
    expect(files['content/not-yet/contact.ts']).toContain('published: false')
  })

  test('a page live in one language is live in that one alone after an apply', async () => {
    const source = await site()
    await source.apply(await source.compile(), { publish: true })
    await source.docs.unpublish(helloKey, ['fr-FR'])

    const { files } = await exported(source)
    const hello = files['content/hello.ts'] ?? files['content/bonjour.ts'] ?? ''
    expect(hello).toContain("published: ['en-US']")
    expect(hello).toContain("'fr-FR': 'Bonjour'")

    const target = await site({ 'content/hello.ts': hello })
    const build = await target.compile()
    expect(build.findings).toEqual([])
    await target.apply(build, { publish: true })
    const states = (await target.docs.byKey(helloKey))?.variants.map((v) => [v.culture, v.state])
    expect(states).toContainEqual(['en-US', 'Published'])
    expect(states).toContainEqual(['fr-FR', 'Draft'])
  })

  test('a language the page has no name in is refused where it is listed', async () => {
    const { compile } = await site({
      'content/hello.ts': item(
        'content/hello.ts',
        'localised',
        "{ name: { 'en-US': 'Hello' }, published: ['fr-FR'], values: {} }",
      ),
    })
    const [finding] = (await compile()).findings
    expect(finding).toMatchObject({ code: 'language-missing', line: 4 })
    expect(finding?.message).toContain('fr-FR')
  })
})

const AREA_KEY = '4d1f6a2e-9c3b-4e58-a7d0-2b6e8f1c3a95'
const GRID_SCHEMA: Record<string, string> = {
  'components/content-types/cardSettings.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const cardSettings = blockType({
  name: 'Card settings',
  properties: { tone: { type: textstring, name: 'Tone' } },
})
`,
  'components/data-types/cardGrid.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { card } from '../../components/content-types/card.type.ts'
import { cardSettings } from '../../components/content-types/cardSettings.type.ts'

export const cardGrid = dataType({
  name: 'Card Grid',
  editor: 'Umbraco.BlockGrid',
  editorUi: 'Umb.PropertyEditorUi.BlockGrid',
  config: { gridColumns: 12 },
  blocks: [
    {
      element: card,
      settings: cardSettings,
      areas: [{ key: '${AREA_KEY}', alias: 'inner', columnSpan: 12, rowSpan: 1 }],
    },
  ],
})
`,
  'components/content-types/gridPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { cardGrid } from '../../components/data-types/cardGrid.type.ts'

export const gridPage = pageType({
  name: 'Grid page',
  allowAtRoot: true,
  properties: { layout: { type: cardGrid, name: 'Layout' } },
})
`,
  'components/content-types/gridPage.tsx': 'export default () => <main />\n',
}

const gridSeed = (blocks: string) => ({
  'content/grid.ts': item(
    'content/grid.ts',
    'gridPage',
    `{ name: 'Grid', values: { layout: ${blocks} } }`,
    ['card', 'cardSettings'],
  ),
})

const GRID_BLOCKS = `[
    {
      type: card,
      alias: 'lead',
      values: { heading: 'Outer' },
      settings: { type: cardSettings, values: { tone: 'dark' } },
      columns: 6,
      rows: 2,
      areas: [{ key: '${AREA_KEY}', blocks: [{ type: card, values: { heading: 'Inner' } }] }],
    },
  ]`

describe(`blocks in a grid, in the content files (${dialectUnderTest})`, () => {
  test('keep their alias, settings, size and areas, in the stored shape', async () => {
    const { compile } = await site(gridSeed(GRID_BLOCKS), GRID_SCHEMA)
    const build = await compile()
    expect(build.findings).toEqual([])
    const grid = stored(nodeAt(build, 'content/grid'), 'layout') as {
      layout: Record<string, Array<Record<string, unknown>>>
      contentData: Array<{ key: string; values: Array<{ alias: string; value: unknown }> }>
      settingsData: Array<{ key: string; values: Array<{ alias: string; value: unknown }> }>
    }
    const [lead] = grid.layout['Umbraco.BlockGrid'] ?? []
    expect(lead).toMatchObject({ alias: 'lead', columnSpan: 6, rowSpan: 2 })
    const areas = lead?.areas as Array<{ key: string; items: Array<{ contentKey: string }> }>
    expect(areas.map((area) => area.key)).toEqual([AREA_KEY])
    const heading = (key: unknown) =>
      grid.contentData.find((c) => c.key === key)?.values.find((v) => v.alias === 'heading')?.value
    expect(heading(lead?.contentKey)).toBe('Outer')
    expect(heading(areas[0]?.items[0]?.contentKey)).toBe('Inner')
    expect(grid.settingsData).toHaveLength(1)
    expect(grid.settingsData[0]?.key).toBe(lead?.settingsKey as string)
    expect(grid.settingsData[0]?.values).toEqual([
      expect.objectContaining({ alias: 'tone', value: 'dark' }),
    ])
  })

  test('a block alias is a name, used once', async () => {
    const twice = await (
      await site(
        gridSeed(
          `[{ type: card, alias: 'lead', values: { heading: 'A' } }, { type: card, alias: 'LEAD', values: { heading: 'B' } }]`,
        ),
        GRID_SCHEMA,
      )
    ).compile()
    expect(twice.findings.map((f) => f.message).join('\n')).toContain(
      'two blocks are called "LEAD"',
    )
    const badly = await (
      await site(gridSeed(`[{ type: card, alias: '1st', values: { heading: 'A' } }]`), GRID_SCHEMA)
    ).compile()
    expect(badly.findings.map((f) => f.message).join('\n')).toContain(
      'an alias is letters, digits, - and _, starting with a letter',
    )
  })

  test('export back as they were written, and build the same bundle again', async () => {
    const source = await site(gridSeed(GRID_BLOCKS), GRID_SCHEMA)
    const first = await source.compile()
    expect((await source.apply(first, { publish: true })).problems).toEqual([])
    const pages = await new NodeRepository(source.h.server.db).children(
      -1,
      ObjectTypes.Document,
      0,
      100,
    )
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-grid-'))
    dirs.push(elsewhere)
    await exportSeed(source.h.server.db, elsewhere, {
      pages: pages.items,
      typescript: typescriptIn(elsewhere, GRID_SCHEMA),
    })
    const written = readFileSync(join(elsewhere, 'content', 'pages', 'grid.ts'), 'utf8')
    for (const said of [
      "alias: 'lead'",
      'columns: 6',
      'rows: 2',
      "tone: 'dark'",
      AREA_KEY,
      "heading: 'Inner'",
    ])
      expect(written).toContain(said)

    const again = await (await site({ 'content/grid.ts': written }, GRID_SCHEMA)).compile()
    expect(again.findings).toEqual([])
    const shape = (build: SeedBuild) => JSON.stringify(nodeAt(build, 'content/grid').values)
    expect(shape(again)).toBe(shape(first))
  })
})

describe(`a date in the content files (${dialectUnderTest})`, () => {
  test('keeps its wall clock on any machine, with a T, a space or a Z (story 286)', async () => {
    const dated = (path: string, value: string) =>
      item(path, 'contentPage', `{ name: 'Dated', values: { launched: '${value}' } }`)
    const { compile } = await site({
      'content/local.ts': dated('content/local.ts', '2026-06-25T09:18:20'),
      'content/text.ts': dated('content/text.ts', '2026-06-25 09:18:20'),
      'content/instant.ts': dated('content/instant.ts', '2026-06-25T09:18:20Z'),
    })
    const build = await compile()
    expect(build.findings).toEqual([])
    for (const path of ['local', 'text', 'instant'])
      expect(stored(nodeAt(build, `content/${path}`), 'launched')).toBe('2026-06-25 09:18:20')
  })
})

describe(`the dictionary in the content files (${dialectUnderTest})`, () => {
  const dictionaryOf = (items: string) =>
    `import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary({\n${items}})\n`
  const withDictionary = async (text: string) => {
    const s = await site()
    writeFileSync(join(s.root, 'content', 'dictionary.ts'), text)
    return s
  }

  test('lands with the rest, and a change is a new bundle', async () => {
    const s = await withDictionary(dictionaryOf("  Nav: { 'en-US': 'Navigation' },\n"))
    const build = await s.compile()
    expect(build.findings).toEqual([])
    await s.apply(build)
    const repo = new DictionaryRepository(s.h.server.db)
    expect((await repo.byName('Nav'))?.translations[0]?.translation).toBe('Navigation')
    expect((await repo.byName('Nav'))?.key).toBe(dictionaryKey('Nav'))
    writeFileSync(
      join(s.root, 'content', 'dictionary.ts'),
      dictionaryOf("  Nav: { 'en-US': 'Menu' },\n"),
    )
    const changed = await s.compile()
    expect(changed.set?.manifest.id).not.toBe(build.set?.manifest.id)
  })

  test('a mistake is a finding, by file and line', async () => {
    const unknown = await withDictionary(
      dictionaryOf("  Nav: {\n    'en-US': 'N',\n    Home: { 'zz-ZZ': 'H' },\n  },\n"),
    )
    expect((await unknown.compile()).findings).toContainEqual(
      expect.objectContaining({
        file: 'content/dictionary.ts',
        code: 'unknown-language',
        line: 6,
      }),
    )
    const broken = await withDictionary(dictionaryOf("  Nav: { 'en-US': 1 },\n"))
    expect((await broken.compile()).findings).toContainEqual(
      expect.objectContaining({ file: 'content/dictionary.ts', code: 'bad-dictionary' }),
    )
  })

  test('a site with no file has no dictionary section', async () => {
    const { compile } = await site()
    expect((await compile()).set?.manifest.carries?.dictionary).toBeUndefined()
  })

  test('bundle build carries it, from its throwaway database', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'seed-dictionary-'))
    dirs.push(root)
    write(root, {
      'schema/schema.ts': SCHEMA_TS,
      'schema/languages.ts': SCHEMA['schema/languages.ts'] as string,
      'content/dictionary.ts': dictionaryOf("  Nav: { 'en-US': 'Navigation' },\n"),
    })
    const built = await buildBundleFromDirectory(root)
    expect(built.problems).toEqual([])
    const udt = built.files?.find((file) => file.path === 'dictionary.udt')
    expect(udt?.text).toContain('Navigation')
    expect(udt?.text).toContain(dictionaryKey('Nav'))
  })
})

describe(`applying a seed (${dialectUnderTest})`, () => {
  test('lands as the import lands a bundle, files and all, and an unchanged seed changes nothing', async () => {
    const { h, compile, apply, value, docs } = await site()
    const first = await apply(await compile(), { publish: true })
    expect(first.runId).toBeDefined()
    const home = seedKey('content/home')
    expect(await value(home, 'title')).toBe('Welcome')
    const mark = seedKey('media/logos/mark.png')
    expect(
      existsSync(
        join(h.server.config.mediaDir, `${mark.replaceAll('-', '').slice(0, 8)}/mark.png`),
      ),
    ).toBe(true)
    expect((await docs.byKeyPublished(home))?.key).toBe(home)
    expect(await docs.byKeyPublished(seedKey('content/home/contact'))).toBeUndefined()

    const versions = (await docs.versions(home)).length
    const again = await apply(await compile())
    expect(again.runId).toBeDefined()
    expect(again.check.counts.update).toBe(0)
    expect((await docs.versions(home)).length).toBe(versions)
  })

  test('a change to the seed is taken, and an edit made here is kept', async () => {
    const { root, compile, apply, value, docs } = await site()
    await apply(await compile())
    const home = seedKey('content/home')
    const about = seedKey('content/home/about')
    const page = await docs.byKey(about)
    await docs.update({
      ...(page as NonNullable<typeof page>),
      values: (page?.values ?? []).map((v) =>
        v.alias === 'title' ? { ...v, value: 'Edited in the back office' } : v,
      ),
    })
    writeFileSync(
      join(root, 'content', 'pages', 'home.ts'),
      readFileSync(join(root, 'content', 'pages', 'home.ts'), 'utf8').replace(
        'Welcome',
        'Welcome back',
      ),
    )
    const result = await apply(await compile())
    expect(result.check.outstanding).toEqual([])
    expect(await value(home, 'title')).toBe('Welcome back')
    expect(await value(about, 'title')).toBe('Edited in the back office')
  })

  test('everything exported, Library and media with their files, builds the same bundle', async () => {
    const source = await site()
    const first = await source.compile()
    await source.apply(first, { publish: true })
    const all = await new NodeRepository(source.h.server.db).children(
      -1,
      ObjectTypes.Document,
      0,
      100,
    )
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-all-'))
    dirs.push(elsewhere)
    await exportSeed(source.h.server.db, elsewhere, {
      pages: all.items,
      library: true,
      media: true,
      files: new MediaFileStore(source.h.server.config.mediaDir),
      typescript: typescriptIn(elsewhere),
    })
    const files: Record<string, string | Buffer> = {}
    const walk = (dir: string, prefix: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path, `${prefix}${name}/`)
        else files[`${prefix}${name}`] = readFileSync(path)
      }
    }
    walk(join(elsewhere, 'content'), '')
    // Read as a person would: shorthand where there is one.
    const home = String(files['pages/home.ts'])
    expect(home).toContain("hero: '/logos/mark.png'")
    expect(home).toContain("card: 'hero-card'")
    expect(home).toContain('{ type: card')

    const target = await site(files)
    const second = await target.compile()
    expect(second.findings).toEqual([])
    const byKey = (build: SeedBuild) => new Map((build.set?.nodes ?? []).map((n) => [n.key, n]))
    const before = byKey(first)
    const after = byKey(second)
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort())
    for (const [key, node] of before) {
      const again = after.get(key) as BundleNode
      const sorted = (n: BundleNode) =>
        n.values
          .map((v) => [`${v.property}|${v.culture ?? ''}`, v.value] as const)
          .sort(([a], [b]) => a.localeCompare(b))
      expect(sorted(again)).toEqual(sorted(node))
      expect(again.variants).toEqual(node.variants)
      expect(again.parent).toBe(node.parent)
      expect(again.sortOrder).toBe(node.sortOrder)
    }
  })

  test('a media folder named .. is exported inside content/media, never above it', async () => {
    const source = await site()
    await source.apply(await source.compile())
    const logos = await resolveNodeRef(source.h.server.db, [ObjectTypes.Media], '/logos')
    if (!logos.ok) throw new Error('no logos folder')
    await new NodeRepository(source.h.server.db).rename(logos.node.id, '..')
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-dots-'))
    dirs.push(elsewhere)
    const exported = await exportSeed(source.h.server.db, elsewhere, {
      pages: [],
      media: true,
      files: new MediaFileStore(source.h.server.config.mediaDir),
    })
    expect(exported.written).toContain('content/media/item/mark.png')
    for (const file of exported.written) expect(file.startsWith('content/media/item/')).toBe(true)
    expect(existsSync(join(elsewhere, 'content', 'mark.png'))).toBe(false)
    expect(readFileSync(join(elsewhere, 'content', 'media', 'item', 'mark.png'))).toEqual(PIXEL)
  })

  test('exported from one site, applied to an empty one, names the same pages', async () => {
    const source = await site()
    await source.apply(await source.compile())
    const homeNode = await resolveNodeRef(source.h.server.db, [ObjectTypes.Document], '/Home')
    if (!homeNode.ok) throw new Error('no Home')
    const elsewhere = mkdtempSync(join(process.cwd(), 'output', 'seed-export-'))
    dirs.push(elsewhere)
    const exported = await exportSeed(source.h.server.db, elsewhere, {
      pages: [homeNode.node],
      typescript: typescriptIn(elsewhere),
    })
    expect(exported.written).toContain('content/pages/home.ts')

    const files: Record<string, string> = {}
    for (const file of exported.written)
      files[file.slice('content/'.length)] = readFileSync(join(elsewhere, file), 'utf8')
    // Pickers that point outside what was exported stay as the keys they were.
    const target = await site({
      ...files,
      'library/hero-card.ts': SEED['library/hero-card.ts'] as string,
      'media/logos/mark.png': PIXEL,
      'media/logos/mark.png.ts': SEED['media/logos/mark.png.ts'] as string,
    })
    const build = await target.compile()
    expect(build.findings).toEqual([])
    await target.apply(build)
    const home = seedKey('content/home')
    expect(await target.value(home, 'title')).toBe('Welcome')
    expect(await target.value(seedKey('content/home/about'), 'title')).toBe('About us')
    const nodes = new NodeRepository(target.h.server.db)
    expect((await nodes.byKey(home))?.text).toBe('Home')
  })
})
