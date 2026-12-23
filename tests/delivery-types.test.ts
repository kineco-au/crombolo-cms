/**
 * Story 052: `crombolo generate --delivery` types a site's Delivery API JSON,
 * and an app using them with `@crombolo/delivery-client` type-checks.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateDeliveryTypes, loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const HERO_KEY = '6f1d2c3b-0000-4000-8000-000000000001'

const SITE: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { approvedColor, contentPicker, datePicker, dropdown, dropdownMultiple, mediaPicker, memberPicker, multiUrlPicker, numeric, pageType, richtext, tags, textstring, trueFalse } from '@crombolo/crombolo/schema'
import { heroBlocks } from '../../components/data-types/heroBlocks.type.ts'
import { mediaTree } from '../../components/data-types/mediaTree.type.ts'
import { seo } from './seo.type.ts'

export const contentPage = pageType({
  name: 'Page',
  description: 'A page of prose',
  allowAtRoot: true,
  compositions: [seo],
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true, description: 'The heading' },
    body: { type: richtext, name: 'Body' },
    count: { type: numeric, name: 'Count' },
    visible: { type: trueFalse, name: 'Visible' },
    published: { type: datePicker, name: 'Published' },
    tags: { type: tags, name: 'Tags' },
    choice: { type: dropdown, name: 'Choice' },
    choices: { type: dropdownMultiple, name: 'Choices' },
    colour: { type: approvedColor, name: 'Colour' },
    image: { type: mediaPicker, name: 'Image' },
    related: { type: contentPicker, name: 'Related' },
    links: { type: multiUrlPicker, name: 'Links' },
    files: { type: mediaTree, name: 'Files' },
    blocks: { type: heroBlocks, name: 'Blocks' },
    member: { type: memberPicker, name: 'Member' },
  },
})
`,
  'components/content-types/seo.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const seo = composition({
  name: 'SEO',
  properties: { metaTitle: { type: textstring, name: 'Meta title' } },
})
`,
  'components/content-types/settings.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const settings = pageType({
  name: 'Settings',
  allowAtRoot: true,
  properties: {
    phone: { type: textstring, name: 'Phone' },
  },
})
`,
  'components/content-types/hero.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const hero = blockType({
  key: '${HERO_KEY}',
  name: 'Hero',
  properties: {
    heading: { type: textstring, name: 'Heading' },
  },
})
`,
  'components/data-types/heroBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { hero } from '../../components/content-types/hero.type.ts'

export const heroBlocks = dataType({
  name: 'Hero blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: {},
  blocks: [{ element: hero }],
})
`,
  'components/data-types/mediaTree.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const mediaTree = dataType({
  name: 'Media tree',
  editor: 'Umbraco.MultiNodeTreePicker',
  editorUi: 'Umb.PropertyEditorUi.ContentPicker',
  config: { startNode: { type: 'media' } },
})
`,
}

const VISITS = {
  'components/content-types/visit.type.ts': `import {
  checkboxList, dropdown, email, formType, numeric, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'

export const visit = formType({
  name: 'Visit',
  properties: {
    email: { type: email, name: 'Your email', description: 'Where we write', mandatory: true },
    day: { type: dropdown, name: 'Day', mandatory: true, choices: ['Thursday', 'Friday'] },
    party: { type: numeric, name: 'Party' },
    company: {
      type: textstring, name: 'Company', mandatory: true, showWhen: { field: 'day', equals: 'Friday' },
    },
    diets: { type: checkboxList, name: 'Diets', source: { kind: 'dictionary', parent: 'diets' } },
    news: { type: trueFalse, name: 'News' },
    plan: { type: upload, name: 'Plan' },
    photos: { type: upload, name: 'Photos', multiple: true },
  },
})
`,
  'components/forms/visits.tsx': `import { defineForm } from '@crombolo/crombolo'
import { visit } from '../content-types/visit.type.ts'

export const Visits = defineForm({ name: 'Book a visit', type: visit })
`,
}

function schemaDir(): string {
  const root = mkdtempSync(join(ROOT, 'output', 'delivery-types-'))
  dirs.push(root)
  writeFiles(root, SITE)
  return join(root, 'schema')
}

function generated(serves?: (alias: string) => boolean): string {
  const loaded = loadSchemaDirectory(schemaDir())
  expect(loaded.problems).toEqual([])
  return generateDeliveryTypes(loaded.set, { serves })
}

function withForms(): string {
  const dir = schemaDir()
  writeFiles(join(dir, '..'), VISITS)
  const { set } = loadSchemaDirectory(dir)
  const { forms, problems } = siteFormsIn(join(dir, '..', 'components'), set)
  expect(problems).toEqual([])
  return generateDeliveryTypes(set, { forms })
}

describe('generateDeliveryTypes', () => {
  test('types each property as the Delivery API writes it, every one nullable', () => {
    const text = generated()
    const page = /export interface ContentPageProperties \{([^}]*)\}/.exec(text)?.[1] ?? ''
    for (const line of [
      '/** The heading */',
      'title: string | null',
      'body: RichTextValue | null',
      'count: number | null',
      'visible: boolean | null',
      'published: string | null',
      'tags: string[] | null',
      'choice: string | null',
      'choices: string[] | null',
      'colour: ApiColor | null',
      'image: Array<MediaWithCrops> | null',
      'related: ContentReference | null',
      'links: ApiLink[] | null',
      'files: MediaReference[] | null',
      'blocks: ApiBlockList<ApiElement<"hero", HeroProperties>, Element> | null',
      "member: '(unsupported)' | null",
      'metaTitle: string | null',
    ])
      expect(page).toContain(line)
  })

  test('lists pages, elements and media by alias, the built-in media types included', () => {
    const text = generated()
    expect(text).toContain('export interface DeliveryTypes {')
    expect(text).toMatch(
      /content: \{\n {4}contentPage: ContentPageProperties\n {4}seo: SeoProperties\n {4}settings: SettingsProperties\n {2}\}/,
    )
    expect(text).toContain('elements: {\n    hero: HeroProperties\n  }')
    expect(text).toContain('Image: ImageMediaProperties')
    expect(text).toContain('export interface ImageMediaProperties {\n}')
    expect(text).toContain(
      "import type { ApiBlockList, ApiColor, ApiContentReference, ApiElement, ApiLink, ApiMediaReference, ApiMediaWithCrops, ContentItem, MediaItem, RichTextValue } from '@crombolo/delivery-client'",
    )
  })

  test('leaves out the page types the API does not serve', () => {
    const text = generated((alias) => alias !== 'settings')
    expect(text).not.toContain('SettingsProperties')
    expect(text).toContain('ContentPageProperties')
  })

  test('types what each form asks as an app answers it, by its alias (story 748)', () => {
    const text = withForms()
    expect(text).toContain('  forms: {\n    visits: VisitsForm\n  }\n}')
    expect(/export interface VisitsForm \{\n([^}]*)\}/.exec(text)?.[1]?.split('\n')).toEqual([
      '  /** Your email — Where we write */',
      '  email: string',
      '  /** Day */',
      '  day: "Thursday" | "Friday"',
      '  /** Party */',
      '  party?: number',
      '  /** Company */',
      '  company?: string',
      '  /** Diets */',
      '  diets?: Array<string>',
      '  /** News */',
      '  news?: boolean',
      '  /** Plan */',
      '  plan?: File',
      '  /** Photos */',
      '  photos?: File[]',
      '',
    ])
    expect(generated()).not.toContain('forms: {')
  })

  test('writes the same file from the same schema', () => {
    expect(generated()).toBe(generated())
  })

  test('types the demo site as it is', () => {
    const loaded = loadSchemaDirectory(join(ROOT, 'sites/harbourstone/schema'))
    const text = generateDeliveryTypes(loaded.set)
    // Highlights are blocks of one element type (story 184); tasting notes are still picked.
    expect(text).toContain(
      'highlights: ApiBlockList<ApiElement<"highlight", HighlightProperties>, Element> | null',
    )
    expect(text).toContain(
      'tastingNotes: Array<ApiElement<"tastingNote", TastingNoteProperties>> | null',
    )
  })
})

/** An app using the generated types: what must compile, and what must not. */
const APP = `import { createDeliveryClient, isExpanded } from '@crombolo/delivery-client'
import type { Content, DeliveryTypes } from './cms-types'

const cms = createDeliveryClient<DeliveryTypes>({ baseUrl: 'https://cms.example.com' })

export async function heading(id: string): Promise<string> {
  const item = await cms.item(id, { expand: 'properties[related]' })
  if (!item) return ''
  if (item.contentType === 'contentPage') {
    const title: string | null = item.properties.title
    const related = item.properties.related
    if (related && isExpanded(related) && related.contentType === 'contentPage')
      return related.properties.title ?? ''
    // @ts-expect-error a reference's properties may be empty until it is expanded
    if (related) return related.properties.title ?? ''
    for (const block of item.properties.blocks?.items ?? []) {
      const words: string | null | undefined = block.content?.properties.heading
      if (words) return words
    }
    return title ?? ''
  }
  // @ts-expect-error settings has no title
  return item.properties.title
}

export async function narrowed(id: string) {
  const item = await cms.item(id, { fields: 'properties[title]' })
  if (item?.contentType !== 'contentPage') return
  const title: string | null | undefined = item.properties.title
  return title
}

export async function listed(): Promise<Content[]> {
  const page = await cms.content({ fetch: 'children:/', sort: 'name:asc', take: 5 })
  const total: number = page.total
  const hits = await cms.search('whisky', { contentType: 'contentPage' })
  const excerpt: string | undefined = hits.items[0]?.excerpt
  void total
  void excerpt
  // @ts-expect-error not a content type alias the site has
  if (page.items[0]?.contentType === 'article') return []
  return page.items
}

export async function visit(typed: FormData): Promise<string> {
  const form = await cms.form('visits')
  if (!form) return ''
  const names: Array<'email' | 'day' | 'party' | 'company' | 'diets' | 'news' | 'plan' | 'photos'> =
    form.fields.map((field) => field.alias)
  await cms.checkForm(form, { day: 'Friday' }, ['day'])
  // @ts-expect-error the form has no such field
  await cms.checkForm(form, {}, ['shoeSize'])
  // @ts-expect-error an answer that is always asked
  await cms.sendForm(form, { day: 'Friday' })
  // @ts-expect-error not one of its choices
  await cms.sendForm(form, { email: 'ada@example.test', day: 'Monday' })
  await cms.sendForm(form, typed)
  await cms.sendForm('visits', typed)
  const sent = await cms.sendForm(form, { email: 'ada@example.test', day: 'Friday', party: 2 })
  if (!sent.ok) return sent.errors[0]?.message ?? names.join()
  const another = await cms.form('5b0c7a1e-0748-4b2a-9f31-6d8e2c5a7b48')
  if (another) await cms.sendForm(another, { anything: ['a', 2, true] })
  return sent.entryId ?? sent.message ?? ''
}
`

describe('an app using the generated types', () => {
  test('type-checks, and refuses what the API would not send', () => {
    const app = mkdtempSync(join(ROOT, 'output', 'delivery-app-'))
    dirs.push(app)
    writeFileSync(join(app, 'cms-types.ts'), withForms())
    writeFileSync(join(app, 'app.ts'), APP)
    const check = Bun.spawnSync(
      [
        'bun',
        'x',
        'tsc',
        '--noEmit',
        '--ignoreConfig',
        '--strict',
        '--target',
        'es2022',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--allowImportingTsExtensions',
        '--lib',
        'es2022,dom',
        '--skipLibCheck',
        join(app, 'app.ts'),
      ],
      { cwd: app, stdout: 'pipe', stderr: 'pipe' },
    )
    expect(`${check.stdout}${check.stderr}`).toBe('')
    expect(check.exitCode).toBe(0)
    expect(readFileSync(join(app, 'cms-types.ts'), 'utf8')).toStartWith('// Generated by')
  })
})
