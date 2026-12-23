/**
 * Story 501: a type's template and the file it is defined in, read and saved from
 * the type's editor by the type's key.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SECTION_ALIASES } from '@crombolo/core'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { sectionRequirements } from '../packages/api-management/src/authorization.ts'
import {
  applyTypeTabs,
  CONTENT_VIEW,
  contentShowing,
  DESIGN_VIEWS,
  definitionOf,
  editorPath,
  FORM_FIELD_MODAL,
  FORM_SETTINGS_VIEW,
  hasPages,
  hasSourceTab,
  hasTemplateTab,
  maySave,
  opensReadOnly,
  previewPage,
  propertiesFound,
  propertyRead,
  refusalMarker,
  SOURCE_WORKSPACES,
  settingsKind,
  sourceLanguage,
  sourceManifests,
  TEMPLATE_VIEW,
  TEMPLATES_VIEW,
  TYPE_CAN_SAVE_CONDITION,
  TYPE_FILES_CONTEXT,
  TYPE_HAS_PAGES_CONDITION,
  TYPE_HAS_SOURCE_CONDITION,
  TYPE_HAS_TEMPLATE_CONDITION,
  TYPE_IS_FORM_CONDITION,
  TYPE_PREVIEW,
  TYPE_PREVIEW_PAGES,
  TYPE_SAVE,
  templateHref,
} from '../packages/backoffice-host/plugin/type-tabs.js'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const TYPES = `${BACKOFFICE}/crombolo/api/types`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const BYLINE = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})
`

const BLOG_POST = `// A post, with its byline.
import { pageType, textstring } from '@crombolo/crombolo/schema'
import { byline } from './byline.type.ts'

export const blogPost = pageType({
  name: 'Blog Post',
  allowAtRoot: true,
  compositions: [byline],
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const HERO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const heroBlock = blockType({
  name: 'Hero Block',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

const TEMPLATE = (says: string) => `import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from './blogPost.type.ts'

export default function BlogPost({ model }: PageProps<typeof blogPost>) {
  return <html><body><h1>${says}: {model.name}</h1></body></html>
}
`

const PHOTO = `import { mediaType } from '@crombolo/crombolo/schema'

export const photo = mediaType({
  key: '5b0c8f7e-2d1a-4c3b-9e8f-7a6b5c4d3e21',
  name: 'Photo',
  allowAtRoot: true,
})
`

const STARS = `import { dataType } from '@crombolo/crombolo/schema'

export const stars = dataType({
  key: '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f',
  name: 'Stars',
  editor: 'Umbraco.TextBox',
})
`

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/media-types/photo.type.ts': PHOTO,
  'components/data-types/stars.type.ts': STARS,
  'components/content-types/byline.type.ts': BYLINE,
  'components/content-types/blogPost.type.ts': BLOG_POST,
  'components/content-types/blogPost.tsx': TEMPLATE('Post'),
  'components/content-types/heroBlock.type.ts': HERO,
}

const roots: string[] = []
const open: Harness[] = []

afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

interface Read {
  alias: string
  kind: string
  template?: string | null
  source?: { path: string; language: string; content: string }
  properties: { alias: string; name: string; kind: string }[]
  pages?: { key: string; name: string }[]
  editable: { template: boolean; type: boolean; source: boolean }
}

async function site(config: Partial<CromboloConfig> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-type-files-'))
  roots.push(root)
  for (const [path, text] of Object.entries(SITE)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const h = await signedInServer({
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
  const send = async (
    method: string,
    alias: string,
    part: string,
    body?: unknown,
    options: { as?: Harness; workspace?: string } = {},
  ) =>
    (options.as ?? h).call(`${TYPES}/${await keyOf(alias)}/${part}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(options.workspace ? { 'crombolo-workspace': options.workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const read = async (alias: string, options: { as?: Harness; workspace?: string } = {}) =>
    (await (await send('GET', alias, 'files', undefined, options)).json()) as Read
  const at = (path: string) => join(root, path)
  const visit = (path = '/') => h.server.fetch(new Request(`http://localhost${path}`))
  const page = async (alias: string, name: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: await keyOf(alias) },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  }
  return { h, root, keyOf, send, read, at, visit, page }
}

describe('a type’s files, read', () => {
  test('a page type has its template and its definition; a composition no template', async () => {
    const { read } = await site()
    const post = await read('blogPost')
    expect(post).toMatchObject({
      alias: 'blogPost',
      kind: 'pages',
      template: TEMPLATE('Post'),
      templatePath: 'components/content-types/blogPost.tsx',
      source: {
        path: 'components/content-types/blogPost.type.ts',
        language: 'typescript',
        content: BLOG_POST,
      },
      editable: { template: true, type: true, source: true },
    })
    const byline = await read('byline')
    expect(byline.kind).toBe('compositions')
    expect('template' in byline).toBe(false)
    expect(byline.editable.template).toBe(false)
    expect(await read('heroBlock')).toMatchObject({
      template: null,
      templatePath: 'components/content-types/heroBlock.tsx',
    })
  })
})

describe('what a type’s editor offers beside its files', () => {
  test('its properties, its compositions’ included, each with its data type', async () => {
    const { read } = await site()
    expect((await read('blogPost')).properties).toEqual([
      { alias: 'title', name: 'Title', kind: 'Textstring' },
      { alias: 'author', name: 'Author', kind: 'Textstring' },
    ])
  })

  test('a page type’s pages, the one edited last first; none listed for a block type', async () => {
    const { h, read, page } = await site()
    await page('blogPost', 'First')
    await page('blogPost', 'Second')
    const first = (await read('blogPost')).pages?.find((p) => p.name === 'First')
    expect((await read('blogPost')).pages?.map((p) => p.name)).toEqual(['Second', 'First'])
    await h.put(`${V1}/document/${first?.key}`, {
      values: [{ alias: 'title', culture: null, segment: null, value: 'Again' }],
      variants: [{ culture: null, segment: null, name: 'First' }],
    })
    expect((await read('blogPost')).pages?.map((p) => p.name)).toEqual(['First', 'Second'])
    expect('pages' in (await read('heroBlock'))).toBe(false)
  })
})

describe('a media, member or data type’s Source', () => {
  test('is its file, read and saved by its key, with Code', async () => {
    const { h, at } = await site()
    const read = async (path: string) =>
      (await (await h.call(`${TYPES}/${path}/files`)).json()) as Read & { name: string }
    const photo = '5b0c8f7e-2d1a-4c3b-9e8f-7a6b5c4d3e21'
    const stars = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'
    expect(await read(`media/${photo}`)).toMatchObject({
      alias: 'photo',
      source: {
        path: 'components/media-types/photo.type.ts',
        language: 'typescript',
        content: PHOTO,
      },
      editable: { template: false, source: true },
    })
    expect((await read(`data/${stars}`)).source?.content).toBe(STARS)

    const save = (path: string, content: string) =>
      h.call(`${TYPES}/${path}/source`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
      })
    const renamed = STARS.replace("name: 'Stars'", "name: 'Star rating'")
    expect((await save(`data/${stars}`, `// Five at most.\n${renamed}`)).status).toBe(200)
    expect(readFileSync(at('components/data-types/stars.type.ts'), 'utf8')).toStartWith(
      '// Five at most.',
    )
    expect((await h.json<{ name: string }>(`${V1}/data-type/${stars}`)).name).toBe('Star rating')

    const refused = await save(
      `media/${photo}`,
      PHOTO.replace("name: 'Photo',", "name: 'Photo',\n  icon: pick(),"),
    )
    expect(refused.status).toBe(400)
    expect(readFileSync(at('components/media-types/photo.type.ts'), 'utf8')).toBe(PHOTO)
  })
})

describe('a template', () => {
  test('a new one is what `crombolo components new` writes, beside its type, and only once', async () => {
    const { send, at } = await site()
    const made = await send('POST', 'heroBlock', 'template/new')
    expect(made.status).toBe(200)
    const written = readFileSync(at('components/content-types/heroBlock.tsx'), 'utf8')
    expect(((await made.json()) as { content: string }).content).toBe(written)
    expect(written).toContain("import type { heroBlock } from './heroBlock.type.ts'")
    expect(written).toContain('BlockProps<typeof heroBlock>')
    expect((await send('POST', 'heroBlock', 'template/new')).status).toBe(409)
  })

  test('one that does not compile is refused with its line, and nothing is written', async () => {
    const { send, at } = await site()
    const broken = TEMPLATE('Post').replace('<h1>', '<h1')
    const checked = await send('POST', 'blogPost', 'template/check', { content: broken })
    expect(checked.status).toBe(400)
    const refusal = (await checked.json()) as { message: string; line: number }
    expect(refusal.line).toBeGreaterThan(0)
    expect((await send('PUT', 'blogPost', 'template', { content: broken })).status).toBe(400)
    expect(readFileSync(at('components/content-types/blogPost.tsx'), 'utf8')).toBe(TEMPLATE('Post'))
    const fine = await send('POST', 'blogPost', 'template/check', { content: TEMPLATE('New') })
    expect(fine.status).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.tsx'), 'utf8')).toBe(TEMPLATE('Post'))
  })

  test('one saved is drawn at once', async () => {
    const { send, page, visit } = await site()
    await page('blogPost', 'Hello')
    expect(await (await visit()).text()).toContain('Post: Hello')
    expect((await send('PUT', 'blogPost', 'template', { content: TEMPLATE('Saved') })).status).toBe(
      200,
    )
    expect(await (await visit()).text()).toContain('Saved: Hello')
  })

  test('Main’s components refuse a file that does not compile, as a workspace does', async () => {
    const { h, at } = await site()
    const made = await h.post(`${V1}/partial-view`, {
      name: 'broken.tsx',
      parent: { path: '/shared' },
      content: 'export const X = () => <p\n',
    })
    expect(made.status).toBe(400)
    expect(existsSync(at('components/shared/broken.tsx'))).toBe(false)
  })
})

describe('the file a type is defined in', () => {
  test('a property added there reaches the type, and the file is kept as written', async () => {
    const { h, send, at, keyOf } = await site()
    const next = BLOG_POST.replace(
      "  properties: { title: { type: textstring, name: 'Title' } },",
      "  properties: {\n    title: { type: textstring, name: 'Title' }, // the heading\n    subtitle: { type: textstring, name: 'Subtitle' },\n  },",
    )
    const saved = await send('PUT', 'blogPost', 'source', { content: next })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(next)
    const type = await new ContentTypeRepository(h.server.db).byKey(await keyOf('blogPost'))
    expect(type?.properties.map((p) => p.alias)).toEqual(['title', 'subtitle'])

    // A save from Design afterwards keeps the comment written there.
    const model = await h.json<Record<string, unknown>>(`${V1}/document-type/${type?.key}`)
    expect(
      (await h.put(`${V1}/document-type/${type?.key}`, { ...model, name: 'Post' })).status,
    ).toBe(200)
    const after = readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')
    expect(after).toContain('// the heading')
    expect(after).toContain("name: 'Post'")
  })

  test('a file outside the form is refused with its line, and left as it was', async () => {
    const { send, at } = await site()
    const next = BLOG_POST.replace("name: 'Blog Post',", "name: 'Blog Post',\n  icon: pick(),")
    const refused = await send('PUT', 'blogPost', 'source', { content: next })
    expect(refused.status).toBe(400)
    const body = (await refused.json()) as { message: string; line: number }
    expect(body.line).toBe(7)
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(BLOG_POST)
  })

  test('an alias is not changed from here', async () => {
    const { send, at } = await site()
    const next = HERO.replace('export const heroBlock', 'export const older')
    const refused = await send('PUT', 'heroBlock', 'source', { content: next })
    expect(refused.status).toBe(400)
    expect(readFileSync(at('components/content-types/heroBlock.type.ts'), 'utf8')).toBe(HERO)
  })
})

describe('who may change a type, and where', () => {
  const group = (alias: string, sections: string[]) => ({
    name: alias,
    alias,
    sections,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: ['Umb.Document.Read'],
    permissions: [],
  })

  test('a type is changed with Structure and Code together; Structure alone opens it', () => {
    const needs = (method: string, path: string) =>
      sectionRequirements({ method, path: `/umbraco/management/api/v1/${path}` } as never)
    expect(needs('put', 'document-type/{id}')).toContainEqual(['code'])
    expect(needs('post', 'document-type')).toContainEqual(['code'])
    expect(needs('get', 'document-type/{id}')).not.toContainEqual(['code'])
  })

  test('someone with Structure and without Code reads every file and changes none', async () => {
    const { h, send, read, keyOf } = await site()
    await h.post(
      `${V1}/user-group`,
      group('modellers', [SECTION_ALIASES.site, SECTION_ALIASES.types]),
    )
    const modeller = await signInAsGroup(h, 'modellers')
    const seen = await read('blogPost', { as: modeller })
    expect(seen.template).toBe(TEMPLATE('Post'))
    expect(seen.editable).toEqual({ template: false, type: false, source: false })
    const tried = await send(
      'PUT',
      'blogPost',
      'template',
      { content: TEMPLATE('X') },
      {
        as: modeller,
      },
    )
    expect(tried.status).toBe(403)
    const model = await modeller.json<Record<string, unknown>>(
      `${V1}/document-type/${await keyOf('blogPost')}`,
    )
    const saved = await modeller.put(`${V1}/document-type/${await keyOf('blogPost')}`, model)
    expect(saved.status).toBe(403)
  })

  test('where the code is locked, nothing is changed', async () => {
    const { read, send, at } = await site({ code: 'locked' })
    expect((await read('blogPost')).editable).toEqual({
      template: false,
      type: false,
      source: false,
    })
    expect((await send('PUT', 'blogPost', 'source', { content: BLOG_POST })).status).toBe(403)
    expect(readFileSync(at('components/content-types/blogPost.tsx'), 'utf8')).toBe(TEMPLATE('Post'))
  })

  test('in a workspace the template and the type are its own; a file’s source is not changed there', async () => {
    const { h, send, read, at, keyOf } = await site({ workspaces: true })
    const opened = await h.post(WORKSPACES, { name: 'Sale' })
    const sale = ((await opened.json()) as { key: string }).key
    expect((await read('blogPost', { workspace: sale })).editable).toEqual({
      template: true,
      type: true,
      source: false,
    })
    // Story 505: a type in TypeScript saved there is the workspace's copy, its comments kept.
    const id = await keyOf('blogPost')
    const model = await h.json<Record<string, unknown>>(`${V1}/document-type/${id}`)
    const renamed = await h.call(`${V1}/document-type/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': sale },
      body: JSON.stringify({ ...model, name: 'Sale Post' }),
    })
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(BLOG_POST)
    const workspace = await new WorkspaceRepository(h.server.db).byKey(sale)
    const own = await new WorkspaceFileRepository(h.server.db).files(workspace?.id as number)
    expect(own.get('components/content-types/blogPost.type.ts')).toBe(
      BLOG_POST.replace("name: 'Blog Post'", "name: 'Sale Post'"),
    )
    expect((await read('heroBlock', { workspace: sale })).editable.type).toBe(true)
    const saved = await send(
      'PUT',
      'blogPost',
      'template',
      { content: TEMPLATE('Sale') },
      {
        workspace: sale,
      },
    )
    expect(saved.status).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.tsx'), 'utf8')).toBe(TEMPLATE('Post'))
    expect((await read('blogPost', { workspace: sale })).template).toBe(TEMPLATE('Sale'))
    expect((await read('blogPost')).template).toBe(TEMPLATE('Post'))
    const source = await send('PUT', 'heroBlock', 'source', { content: HERO }, { workspace: sale })
    expect(source.status).toBe(403)
  })
})

describe('a type’s tabs, in the back office', () => {
  const editable = (type: boolean, template: boolean, source: boolean) => ({
    editable: { type, template, source },
  })

  test('opens read-only only when the server says its type cannot be changed', () => {
    expect(opensReadOnly(editable(false, true, false))).toBe(true)
    expect(opensReadOnly(editable(true, true, true))).toBe(false)
    expect(opensReadOnly(null)).toBe(false)
  })

  test('offers Save while anything of it can be written, and for a type not yet saved', () => {
    expect(maySave(editable(false, false, false))).toBe(false)
    expect(maySave(editable(false, true, false))).toBe(true)
    expect(maySave(null)).toBe(true)
  })

  test('has Template for a page or block type, and Source for one defined in a file', () => {
    expect(hasTemplateTab({ template: null })).toBe(true)
    expect(hasTemplateTab({ kind: 'compositions' })).toBe(false)
    expect(hasSourceTab({ source: { path: 'x', language: 'typescript', content: '' } })).toBe(true)
    expect(hasSourceTab({})).toBe(false)
    expect(sourceLanguage()).toBe('tsx')
  })

  test('shows a type on Settings as the kind it is listed under (526)', () => {
    expect(settingsKind({ kind: 'pages' })).toBe('page')
    expect(settingsKind({ kind: 'blocks' })).toBe('block')
    expect(settingsKind({ kind: 'compositions' })).toBe('composition')
    expect(settingsKind({ kind: 'media' })).toBeUndefined()
    expect(settingsKind(undefined)).toBeUndefined()
  })

  test('names the file to the editor as a path under components', () => {
    expect(editorPath('components/content-types/blogPost.type.ts')).toBe(
      '/content-types/blogPost.type.ts',
    )
    expect(editorPath('components/data-types/stars.type.ts')).toBe('/data-types/stars.type.ts')
  })

  test('marks a refusal at its whole line, and nothing without one', () => {
    expect(refusalMarker({ message: 'Unexpected }', line: 4 }, 10)).toEqual({
      startLineNumber: 4,
      startColumn: 1,
      endLineNumber: 4,
      endColumn: 11,
      message: 'Unexpected }',
    })
    expect(refusalMarker({ message: 'No' }, 0)).toBeUndefined()
  })

  test('lists the properties a Find matches, by name, alias or kind, and writes one as its value', () => {
    const properties = [
      { alias: 'title', name: 'Title', kind: 'Textstring' },
      { alias: 'heroImage', name: 'Hero', kind: 'Media Picker' },
    ]
    expect(propertiesFound(properties, '')).toEqual(properties)
    expect(propertiesFound(properties, 'MEDIA').map((p: { alias: string }) => p.alias)).toEqual([
      'heroImage',
    ])
    expect(propertiesFound(properties, 'tit').map((p: { alias: string }) => p.alias)).toEqual([
      'title',
    ])
    expect(propertyRead('title')).toBe("{model.value('title')}")
  })

  test('previews the page last previewed while it is still the type’s, else the one edited last', () => {
    const pages = [
      { key: 'a', name: 'Latest' },
      { key: 'b', name: 'Older' },
    ]
    expect(previewPage(pages, 'b')?.name).toBe('Older')
    expect(previewPage(pages, 'gone')?.name).toBe('Latest')
    expect(previewPage([], null)).toBeUndefined()
    expect(hasPages({ pages })).toBe(true)
    expect(hasPages({ pages: [] })).toBe(false)
    expect(hasPages({})).toBe(false)
  })

  test('Content shows Source only where it was chosen and the type has a file', () => {
    const filed = { source: { path: 'components/home.type.ts' } }
    expect(contentShowing(filed, 'source')).toBe('source')
    expect(contentShowing(filed, 'design')).toBe('design')
    expect(contentShowing(filed, undefined)).toBe('design')
    expect(contentShowing({}, 'source')).toBe('design')
    expect(contentShowing(undefined, 'source')).toBe('design')
  })

  test('media and member types have a Content tab in place of Design, with the type’s compositions', () => {
    const [media, member] = SOURCE_WORKSPACES.slice(0, 2).map(sourceManifests)
    for (const [manifests, name] of [
      [media, 'MediaType'],
      [member, 'MemberType'],
    ] as const) {
      expect(manifests?.[1]).toMatchObject({
        type: 'workspaceView',
        alias: `Crombolo.WorkspaceView.${name}.Content`,
        meta: {
          label: 'Content',
          pathname: 'design',
          compositionRepositoryAlias: `Umb.Repository.${name}.Composition`,
        },
      })
      expect(manifests?.some((m) => m.alias.endsWith('.Source'))).toBe(false)
    }
    expect(CONTENT_VIEW).toMatchObject({
      alias: 'Crombolo.WorkspaceView.DocumentType.Content',
      weight: 1000,
      meta: { label: 'Content', pathname: 'design' },
      conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.DocumentType' }],
    })
  })

  test('data types have Source and our Save, and nothing else of a type’s', () => {
    const [context, view, save] = sourceManifests(
      SOURCE_WORKSPACES[2] as (typeof SOURCE_WORKSPACES)[number],
    )
    expect(SOURCE_WORKSPACES.map((w) => w.of)).toEqual(['media', 'member', 'data'])
    expect(context).toMatchObject({ type: 'workspaceContext' })
    expect(['document-type', 'media-type', 'member-type', 'data-type'].map(definitionOf)).toEqual([
      'document',
      'media',
      'member',
      'data',
    ])
    expect(view?.conditions).toContainEqual({
      alias: 'Umb.Condition.WorkspaceAlias',
      match: 'Umb.Workspace.DataType',
    })
    expect(save).toMatchObject({ overwrites: ['Umb.WorkspaceAction.DataType.Save'] })
  })

  test('a page’s Edit template opens its type’s Template tab', () => {
    expect(templateHref('k')).toBe(
      'section/content/structure/workspace/document-type/edit/k/view/template',
    )
  })

  test('replaces Umbraco’s Templates and Design views and Save with its own', () => {
    const registered: unknown[] = []
    const excluded: string[] = []
    const appended: [string, unknown][] = []
    applyTypeTabs({
      register: (manifest: unknown) => registered.push(manifest),
      exclude: (alias: string) => excluded.push(alias),
      appendCondition: (alias: string, condition: unknown) => appended.push([alias, condition]),
    })
    expect(registered).toEqual([
      TYPE_FILES_CONTEXT,
      TYPE_CAN_SAVE_CONDITION,
      TYPE_HAS_TEMPLATE_CONDITION,
      TYPE_HAS_SOURCE_CONDITION,
      TYPE_HAS_PAGES_CONDITION,
      TYPE_IS_FORM_CONDITION,
      FORM_FIELD_MODAL,
      FORM_SETTINGS_VIEW,
      TEMPLATE_VIEW,
      CONTENT_VIEW,
      TYPE_SAVE,
      TYPE_PREVIEW,
      TYPE_PREVIEW_PAGES,
      ...SOURCE_WORKSPACES.flatMap(sourceManifests),
    ])
    expect(excluded).toEqual([TEMPLATES_VIEW, ...DESIGN_VIEWS])
    expect(TYPE_SAVE.overwrites).toEqual(['Umb.WorkspaceAction.DocumentType.Save'])
    // Where ours is hidden Umbraco's would show again, so it is hidden by the same rule.
    expect(appended).toEqual([
      ['Umb.WorkspaceAction.DocumentType.Save', { alias: TYPE_CAN_SAVE_CONDITION.alias }],
      [
        'Umb.WorkspaceView.DocumentType.Settings',
        { alias: TYPE_IS_FORM_CONDITION.alias, match: false },
      ],
    ])
    expect(TYPE_SAVE.conditions).toContainEqual({ alias: TYPE_CAN_SAVE_CONDITION.alias })
  })
})
