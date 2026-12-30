/**
 * Story 498: a page type has one template, the file of its name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ChangeRepository, ContentTypeRepository } from '@crombolo/data'
import { duplicateTemplates, Renderer, templatesIn } from '@crombolo/render'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import {
  followTypeRename,
  templateRenameEdits,
} from '../packages/server/src/type-template-rename.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const view = (says: string) =>
  `export default function Page({ model }: any) {\n  return <html><body><h1>${says}: {model.name}</h1></body></html>\n}\n`

const type = (alias: string) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = pageType({\n  name: '${alias}',\n  allowAtRoot: true,\n  properties: { title: { type: textstring, name: 'Title' } },\n})\n`

const roots: string[] = []
const open: Harness[] = []

afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function files(entries: Record<string, string>): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-type-templates-'))
  roots.push(root)
  for (const [path, text] of Object.entries(entries)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

async function site(entries: Record<string, string>, config: Partial<CromboloConfig> = {}) {
  const root = files({ 'schema/schema.ts': SCHEMA_TS, ...entries })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components'), ...config },
  })
  open.push(h)
  const typeKey = async (alias: string) =>
    (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (alias: string, name: string, template?: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: await typeKey(alias) },
      ...(template ? { template: { id: template } } : {}),
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const visit = (path: string) => h.server.fetch(new Request(`http://localhost${path}`))
  return { h, root, typeKey, send, page, visit }
}

describe('a type’s template is the file of its name', () => {
  test('is found under content-types/ in any sub-folder, a page’s and a block’s alike (story 520)', () => {
    const root = files({
      'content-types/home.tsx': '',
      'content-types/blog/blogPost.tsx': '',
      'content-types/blog/parts/byline.tsx': '',
      'content-types/folder/page.tsx': '',
      'content-types/cards/hero.tsx': '',
      'shared/layout.tsx': '',
      'blogPost.tsx': '',
    })
    expect(Object.fromEntries(templatesIn(root, 'type'))).toEqual({
      home: 'content-types/home',
      blogPost: 'content-types/blog/blogPost',
      byline: 'content-types/blog/parts/byline',
      page: 'content-types/folder/page',
      hero: 'content-types/cards/hero',
    })
  })

  test('two files of one name are named, and the first in path order draws', () => {
    const root = files({ 'content-types/a/post.tsx': '', 'content-types/b/post.tsx': '' })
    expect(templatesIn(root, 'type').get('post')).toBe('content-types/a/post')
    expect(duplicateTemplates(root, 'type')).toEqual([
      { type: 'post', aliases: ['content-types/a/post', 'content-types/b/post'] },
    ])
  })

  test('an extension’s component of the type’s name draws it, and the site’s file wins', () => {
    const extensionComponents = {
      templateAlias: (alias: string) => (alias === 'brochure' ? `brochures/${alias}` : undefined),
    } as never
    const bare = files({ 'shared/layout.tsx': '' })
    const theirs = new Renderer({
      cache: undefined as never,
      componentsDir: bare,
      extensionComponents,
    })
    expect(theirs.templateOf('brochure')).toBe('brochures/brochure')
    expect(theirs.templateOf('other')).toBeUndefined()

    const own = files({ 'content-types/brochure.tsx': '' })
    const ours = new Renderer({
      cache: undefined as never,
      componentsDir: own,
      extensionComponents,
    })
    expect(ours.templateOf('brochure')).toBe('content-types/brochure')
  })
})

describe('a type file that names a template', () => {
  for (const line of ["components: ['home']", "defaultComponent: 'home'"])
    test(`is refused: ${line}`, () => {
      const source = `import { pageType } from '@crombolo/crombolo/schema'\nexport const home = pageType({ name: 'Home', ${line} })\n`
      const root = files({
        'schema/schema.ts': SCHEMA_TS,
        'components/content-types/home.type.ts': source,
      })
      const problems = loadSchemaDirectory(join(root, 'schema')).problems
      expect(problems.map((problem) => problem.message)).toEqual([
        "a type's template is the file of its name beside it",
      ])
    })
})

describe('a renamed type', () => {
  test('takes its template, whose import of the definition keeps its name', () => {
    const root = files({
      'content-types/blog/article.tsx':
        "import { article, type Other } from './article.type.ts'\nexport default () => article.name\n",
    })
    const edits = templateRenameEdits(root, 'article', 'blogPost')
    expect(edits).toEqual([
      { file: join(root, 'content-types/blog/article.tsx'), next: null },
      {
        file: join(root, 'content-types/blog/blogPost.tsx'),
        next: "import { blogPost as article, type Other } from './blogPost.type.ts'\nexport default () => article.name\n",
      },
    ])
  })

  test('with no template changes no file, and a taken name is refused', () => {
    const root = files({ 'content-types/a.tsx': '', 'content-types/b.tsx': '' })
    expect(templateRenameEdits(root, 'none', 'other')).toEqual([])
    expect(() => templateRenameEdits(root, 'a', 'b')).toThrow(
      'there is already a template named "b"',
    )
    expect(followTypeRename("import { x } from './other.type.ts'\n", 'a', 'b')).toBe(
      "import { x } from './other.type.ts'\n",
    )
  })
})

describe('a site', () => {
  test('draws a page with its type’s template, whatever template the save carried', async () => {
    const { h, page, visit, typeKey } = await site({
      'components/content-types/blog/post.type.ts': type('post'),
      'components/content-types/home.type.ts': type('home'),
      'components/content-types/blog/post.tsx': view('Post'),
      'components/content-types/home.tsx': view('Home'),
    })
    const other = typeTemplateKey(await typeKey('home'))
    const key = await page('post', 'First', other)
    expect(await (await visit('/')).text()).toContain('<h1>Post: First</h1>')

    const read = await h.json<{ template: { id: string } | null }>(`${V1}/document/${key}`)
    expect(read.template).toEqual({ id: typeTemplateKey(await typeKey('post')) })

    const saved = await h.put(`${V1}/document/${key}`, {
      template: { id: other },
      values: [{ alias: 'title', culture: null, segment: null, value: 'First' }],
      variants: [{ culture: null, segment: null, name: 'First' }],
    })
    expect(saved.status).toBe(200)
    const again = await h.json<{ template: { id: string } | null }>(`${V1}/document/${key}`)
    expect(again.template).toEqual({ id: typeTemplateKey(await typeKey('post')) })
  })

  test('a type answers its one template, and none where it has no file', async () => {
    const { h, typeKey } = await site({
      'components/content-types/home.type.ts': type('home'),
      'components/content-types/settings.type.ts': type('settings'),
      'components/content-types/home.tsx': view('Home'),
    })
    type Answer = { allowedTemplates: { id: string }[]; defaultTemplate: { id: string } | null }
    const home = await typeKey('home')
    const answered = await h.json<Answer>(`${V1}/document-type/${home}`)
    expect(answered.allowedTemplates).toEqual([{ id: typeTemplateKey(home) }])
    expect(answered.defaultTemplate).toEqual({ id: typeTemplateKey(home) })
    const bare = await h.json<Answer>(`${V1}/document-type/${await typeKey('settings')}`)
    expect(bare.allowedTemplates).toEqual([])
    expect(bare.defaultTemplate).toBeNull()
  })

  test('a type with no template has no page: not found, and out of the sitemap', async () => {
    const { h, page, visit } = await site({
      'components/content-types/home.type.ts': type('home'),
      'components/content-types/settings.type.ts': type('settings'),
      'components/content-types/home.tsx': view('Home'),
    })
    await page('home', 'Home')
    const key = await page('settings', 'Settings')
    const answer = await visit('/settings')
    expect(answer.status).toBe(404)
    expect(await answer.text()).not.toContain('template')
    const sitemap = await (await visit('/sitemap.xml')).text()
    expect(sitemap).toContain('<loc>http://localhost/</loc>')
    expect(sitemap).not.toContain('settings')
    const read = await h.json<{ template: unknown }>(`${V1}/document/${key}`)
    expect(read.template).toBeNull()
  })

  test('the template routes read and write the type’s file', async () => {
    const { h, root, typeKey, send } = await site({
      'components/content-types/home.type.ts': type('home'),
      'components/content-types/post.type.ts': type('post'),
      'components/content-types/home.tsx': view('Home'),
    })
    const home = typeTemplateKey(await typeKey('home'))
    const read = await h.json<{ alias: string; content: string }>(`${V1}/template/${home}`)
    expect(read.content).toContain('Home:')

    const body = { name: 'Home', alias: read.alias, content: view('Changed') }
    expect((await send('PUT', `${V1}/template/${home}`, body)).status).toBe(200)
    expect(readFileSync(join(root, 'components/content-types/home.tsx'), 'utf8')).toContain(
      'Changed:',
    )

    const made = await send('POST', `${V1}/template`, {
      name: 'Post',
      alias: 'post',
      content: view('Post'),
    })
    expect(made.status).toBe(201)
    expect(made.headers.get('umb-generated-resource')).toBe(typeTemplateKey(await typeKey('post')))
    expect(existsSync(join(root, 'components/content-types/post.tsx'))).toBe(true)

    const stray = await send('POST', `${V1}/template`, {
      name: 'Stray',
      alias: 'stray',
      content: view('Stray'),
    })
    expect(stray.status).toBe(400)
    expect(existsSync(join(root, 'components/content-types/stray.tsx'))).toBe(false)

    expect((await send('DELETE', `${V1}/template/${home}`)).status).toBe(200)
    expect(existsSync(join(root, 'components/content-types/home.tsx'))).toBe(false)
    expect((await h.call(`${V1}/template/${home}`)).status).toBe(404)
  })

  test('in a workspace a template is the workspace’s until merged, and the change lists it', async () => {
    const { h, root, typeKey, send } = await site(
      {
        'components/content-types/home.type.ts': type('home'),
        'components/content-types/home.tsx': view('Home'),
      },
      { workspaces: true },
    )
    const file = join(root, 'components/content-types/home.tsx')
    const home = typeTemplateKey(await typeKey('home'))
    const opened = await send('POST', WORKSPACES, { name: 'Sale' })
    expect(opened.status).toBe(201)
    const sale = (await opened.json()) as { key: string }

    const body = { name: 'Home', alias: 'content-types/home', content: view('Sale') }
    expect((await send('PUT', `${V1}/template/${home}`, body, sale.key)).status).toBe(200)
    expect(readFileSync(file, 'utf8')).toContain('Home:')
    const theirs = await (
      await h.call(`${V1}/template/${home}`, { headers: { 'crombolo-workspace': sale.key } })
    ).json()
    expect((theirs as { content: string }).content).toContain('Sale:')

    expect((await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
    expect(readFileSync(file, 'utf8')).toContain('Sale:')
    const changes = new ChangeRepository(h.server.db)
    const items = []
    for (const change of (await changes.list()).items)
      for (const item of await changes.itemsOf(change.id)) items.push(item)
    const listed = items.filter((item) => item.path === 'components/content-types/home.tsx')
    expect(listed).toHaveLength(1)
    expect(listed[0]?.kind).not.toBe('outside')
  })

  test('on a locked site a template write with no workspace is refused, and nothing is written', async () => {
    const { root, typeKey, send } = await site(
      {
        'components/content-types/home.type.ts': type('home'),
        'components/content-types/home.tsx': view('Home'),
      },
      { contentEditing: 'locked' },
    )
    const home = typeTemplateKey(await typeKey('home'))
    const body = { name: 'Home', alias: 'content-types/home', content: view('Changed') }
    const refused = await send('PUT', `${V1}/template/${home}`, body)
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(readFileSync(join(root, 'components/content-types/home.tsx'), 'utf8')).toContain('Home:')
  })
})
