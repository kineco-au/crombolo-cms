/**
 * Story 510: a page type, block type or composition made another kind from the back
 * office: refused while it is used as what it is, what it loses said first, and its
 * template kept as shared code or deleted on becoming a composition.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { asKind, loadSchemaDirectory, type SchemaContentType, settingsLost } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const TYPES = `${BACKOFFICE}/crombolo/api/types`

const LANDING = `import { pageType, textstring } from '@crombolo/crombolo/schema'

// The campaign landing page.
export const landing = pageType({
  name: 'Landing',
  allowAtRoot: true,
  siteSearch: false,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const LANDING_VIEW = `import type { PageProps } from '@crombolo/crombolo'
import type { landing } from './landing.type.ts'

export default function Landing({ model }: PageProps<typeof landing>) {
  return <html><body>{model.name}</body></html>
}
`
const BYLINE = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})
`
const POST = `import { pageType } from '@crombolo/crombolo/schema'
import { byline } from './byline.type.ts'

export const post = pageType({ name: 'Post', compositions: [byline] })
`
const HOME = `import { pageType } from '@crombolo/crombolo/schema'
import { post } from './post.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  allowAtRoot: true,
  get allowChildren() {
    return [post]
  },
})
`
const block = (alias: string) => `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = blockType({
  name: '${alias}',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`
const BLOCKS = `import { dataType } from '@crombolo/crombolo/schema'
import { heroBlock } from '../content-types/heroBlock.type.ts'

export const pageBlocks = dataType({
  name: 'Page Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: heroBlock }],
})
`

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/landing.type.ts': LANDING,
  'components/content-types/landing.tsx': LANDING_VIEW,
  'components/content-types/byline.type.ts': BYLINE,
  'components/content-types/post.type.ts': POST,
  'components/content-types/homePage.type.ts': HOME,
  'components/content-types/heroBlock.type.ts': block('heroBlock'),
  'components/content-types/quoteBlock.type.ts': block('quoteBlock'),
  'components/data-types/pageBlocks.type.ts': BLOCKS,
}

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

interface Choices {
  kind: string
  template: boolean
  choices: { kind: string; usedBy: string[]; loses: string[] }[]
}

async function site(config: Partial<CromboloConfig> = {}, files: Record<string, string> = SITE) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-kind-'))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      ...config,
    },
  })
  open.push(h)
  const keyOf = async (alias: string) =>
    (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key as string
  const send = async (method: string, alias: string, body?: unknown, workspace?: string) =>
    h.call(`${TYPES}/${await keyOf(alias)}/kind`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const choices = async (alias: string) => (await (await send('GET', alias)).json()) as Choices
  const at = (path: string) => join(root, path)
  const read = (path: string) => readFileSync(at(path), 'utf8')
  const problems = () =>
    loadSchemaDirectory(at('schema'), { componentsDir: at('components') }).problems
  return { h, send, choices, at, read, problems, keyOf }
}

describe('what a type may become', () => {
  test('each other kind, with the settings it would lose', async () => {
    const { choices } = await site()
    const asked = await choices('landing')
    expect(asked.kind).toBe('pages')
    expect(asked.template).toBe(true)
    expect(asked.choices).toEqual([
      {
        kind: 'blocks',
        usedBy: [],
        loses: ['Allowed at the root', 'Left out of site search'],
      },
      {
        kind: 'compositions',
        usedBy: [],
        loses: ['Allowed at the root', 'Left out of site search'],
      },
    ])
  })
})

describe('the settings a kind holds', () => {
  test('a block type offered in the Library loses that, and only that, as a page type', () => {
    const block = {
      alias: 'quote',
      isElement: true,
      allowInLibrary: true,
      allowAtRoot: false,
      allowChildren: [],
      cleanup: { prevent: false },
    } as unknown as SchemaContentType
    expect(settingsLost(block, 'pages')).toEqual(['Allowed in the Library'])
    expect(settingsLost(block, 'compositions')).toEqual(['Allowed in the Library'])
    expect(asKind(block, 'pages')).toMatchObject({ isElement: false, allowInLibrary: false })
    expect(block.allowInLibrary).toBe(true)
  })
})

describe('a type made another kind', () => {
  test('a page type with no pages becomes a block type, its template beside it', async () => {
    const { h, send, read, at, problems } = await site()
    const changed = await send('POST', 'landing', { to: 'blocks' })
    expect(changed.status, await changed.clone().text()).toBe(200)
    const text = read('components/content-types/landing.type.ts')
    expect(text).toBe(`import { blockType, textstring } from '@crombolo/crombolo/schema'

// The campaign landing page.
export const landing = blockType({
  name: 'Landing',
  properties: { title: { type: textstring, name: 'Title' } },
})
`)
    expect(existsSync(at('components/content-types/landing.tsx'))).toBe(true)
    expect(problems()).toEqual([])
    const type = await new ContentTypeRepository(h.server.db).byAlias('landing')
    expect(type?.isElement).toBe(true)
  })

  test('a page type becomes a composition, its template kept as shared code', async () => {
    const { send, read, at, problems } = await site()
    const changed = await send('POST', 'landing', { to: 'compositions', template: 'keep' })
    expect(changed.status, await changed.clone().text()).toBe(200)
    expect(read('components/content-types/landing.type.ts')).toContain(
      'export const landing = composition({',
    )
    expect(existsSync(at('components/content-types/landing.tsx'))).toBe(false)
    expect(read('components/shared/landing.tsx')).toContain(
      "import type { landing } from '../content-types/landing.type.ts'",
    )
    expect(problems()).toEqual([])
  })

  test('or deleted, as chosen; and the choice is asked for', async () => {
    const { send, at } = await site()
    expect((await send('POST', 'landing', { to: 'compositions' })).status).toBe(400)
    const changed = await send('POST', 'landing', { to: 'compositions', template: 'delete' })
    expect(changed.status, await changed.clone().text()).toBe(200)
    expect(existsSync(at('components/content-types/landing.tsx'))).toBe(false)
    expect(existsSync(at('components/shared/landing.tsx'))).toBe(false)
  })

  test('a block type no data type allows becomes a page type', async () => {
    const { h, send, read, problems } = await site()
    const changed = await send('POST', 'quoteBlock', { to: 'pages' })
    expect(changed.status, await changed.clone().text()).toBe(200)
    expect(read('components/content-types/quoteBlock.type.ts')).toContain(
      'export const quoteBlock = pageType({',
    )
    expect(problems()).toEqual([])
    expect((await new ContentTypeRepository(h.server.db).byAlias('quoteBlock'))?.isElement).toBe(
      false,
    )
  })

  test('a composition becomes a page type, losing nothing and gaining no template', async () => {
    const { send, choices, at } = await site(
      {},
      {
        ...SITE,
        'components/content-types/post.type.ts': POST.replace(
          ', compositions: [byline]',
          '',
        ).replace("import { byline } from './byline.type.ts'\n", ''),
      },
    )
    const asked = await choices('byline')
    expect(asked.choices.find((c) => c.kind === 'pages')?.loses).toEqual([])
    const changed = await send('POST', 'byline', { to: 'pages' })
    expect(changed.status, await changed.clone().text()).toBe(200)
    expect(existsSync(at('components/content-types/byline.tsx'))).toBe(false)
  })
})

describe('a type in use as what it is', () => {
  test('is refused, with what uses it, and nothing changes', async () => {
    const { send, choices, read } = await site()
    expect((await choices('post')).choices[0]?.usedBy).toEqual(['Home Page allows it as a child'])
    const post = await send('POST', 'post', { to: 'blocks' })
    expect(post.status).toBe(409)
    expect(((await post.json()) as { message: string }).message).toContain(
      'Home Page allows it as a child',
    )
    expect(read('components/content-types/post.type.ts')).toBe(POST)

    expect((await choices('heroBlock')).choices[0]?.usedBy).toEqual([
      'Page Blocks has it as a block',
    ])
    expect((await send('POST', 'heroBlock', { to: 'pages' })).status).toBe(409)
    expect((await choices('byline')).choices[0]?.usedBy).toEqual(['Post is composed of it'])
    expect((await send('POST', 'byline', { to: 'pages' })).status).toBe(409)
  })

  test('a page type with pages made of it is refused', async () => {
    const { h, send, keyOf, read } = await site()
    const made = await h.post(`${V1}/document`, {
      documentType: { id: await keyOf('landing') },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Spring' }],
    })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const refused = await send('POST', 'landing', { to: 'blocks' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain(
      '1 page is made of it',
    )
    expect(read('components/content-types/landing.type.ts')).toBe(LANDING)
  })
})

describe('where nothing may change, nothing is offered', () => {
  test('code locked', async () => {
    const { send, read } = await site({ code: 'locked' })
    expect((await send('GET', 'landing')).status).toBe(403)
    expect((await send('POST', 'landing', { to: 'blocks' })).status).toBe(403)
    expect(read('components/content-types/landing.type.ts')).toBe(LANDING)
  })
})

describe('in a workspace (story 906)', () => {
  test('its own copy changes, and Main’s does not', async () => {
    const { h, send, read } = await site({ workspaces: true })
    const made = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Sale' })
    const workspace = ((await made.json()) as { key: string }).key
    const listed = async (header?: string) =>
      (await (
        await h.call(TYPES, { headers: header ? { 'crombolo-workspace': header } : {} })
      ).json()) as { kindChangeable: boolean }
    expect((await listed()).kindChangeable).toBe(true)
    expect((await listed(workspace)).kindChangeable).toBe(true)
    expect((await send('POST', 'heroBlock', { to: 'pages' }, workspace)).ok).toBe(false)
    expect((await send('POST', 'landing', { to: 'blocks' }, workspace)).status).toBe(200)
    const kind = async (header?: string) =>
      ((await (await send('GET', 'landing', undefined, header)).json()) as Choices).kind
    expect([await kind(workspace), await kind()]).toEqual(['blocks', 'pages'])
    expect(read('components/content-types/landing.type.ts')).toBe(LANDING)
  })
})
