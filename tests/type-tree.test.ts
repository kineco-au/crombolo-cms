/**
 * Story 500: page types, block types and compositions listed by kind, in folders
 * that are the folders on disk.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SECTION_ALIASES } from '@crombolo/core'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { kindByUse, loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { followMoves } from '../packages/server/src/file-moves.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

const TYPES = `${BACKOFFICE}/crombolo/api/types`

const BYLINE = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})
`

const BLOG_POST = `// A post, with its byline.
import { pageType, textstring } from '@crombolo/crombolo/schema'
import { byline } from '../compositions/byline.type.ts'

export const blogPost = pageType({
  name: 'Blog Post',
  allowAtRoot: true,
  compositions: [byline],
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const HOME = `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { blogPost } from './blogPost.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  allowAtRoot: true,
  get allowChildren() {
    return [blogPost]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const HERO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const heroBlock = blockType({
  name: 'Hero Block',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

const TEMPLATE = `import type { PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import type { blogPost } from './blogPost.type.ts'

export default function BlogPost({ model }: PageProps<typeof blogPost>) {
  return <Layout><h1>Post: {model.name}</h1></Layout>
}
`

const LAYOUT =
  'export const Layout = ({ children }: { children?: any }) => <html><body>{children}</body></html>\n'

const toml = (alias: string, extra = '', property = 'title') =>
  `[content-type]\nalias = "${alias}"\nname = "${alias}"\n${extra}\n` +
  `[[property]]\nalias = "${property}"\nname = "${property}"\ntype = "textstring"\n`

const SITE = {
  'schema/schema.toml': '[schema]\nversion = "1.0.0"\n',
  'schema/content-types/legacy.toml': toml('legacy', 'compositions = ["oldFields"]'),
  'schema/content-types/oldFields.toml': toml('oldFields', '', 'summary'),
  'schema/content-types/oldBlock.toml': toml('oldBlock', 'is-element = true'),
  'components/compositions/byline.type.ts': BYLINE,
  'components/pages/blogPost.type.ts': BLOG_POST,
  'components/pages/blogPost.tsx': TEMPLATE,
  'components/pages/homePage.type.ts': HOME,
  'components/blocks/heroes/heroBlock.type.ts': HERO,
  'components/shared/layout.tsx': LAYOUT,
}

const roots: string[] = []
const open: Harness[] = []

afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

interface ListedKind {
  folders: string[]
  items: { alias: string; folder: string; movable: boolean; key: string }[]
}

interface Listed {
  editable: boolean
  kinds: { pages: ListedKind; blocks: ListedKind; compositions: ListedKind }
}

async function site(config: Partial<CromboloConfig> = {}, entries: Record<string, string> = SITE) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-type-tree-'))
  roots.push(root)
  for (const [path, text] of Object.entries(entries)) {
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
  const send = (as: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    as.call(`${TYPES}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const listed = async (as: Harness = h, workspace?: string) =>
    (await (await send(as, 'GET', '', undefined, workspace)).json()) as Listed
  const at = (path: string) => join(root, path)
  const problems = () =>
    loadSchemaDirectory(at('schema'), { componentsDir: at('components') }).problems
  return { h, root, send, listed, at, problems }
}

const names = (kind: ListedKind) =>
  kind.items.map((item) => `${item.folder ? `${item.folder}/` : ''}${item.alias}`).sort()

describe('imports follow a moved file', () => {
  const moves = new Map([
    ['/s/components/pages/blogPost.type.ts', '/s/components/pages/blog/blogPost.type.ts'],
    ['/s/components/pages/blogPost.tsx', '/s/components/pages/blog/blogPost.tsx'],
  ])

  test('what the moved file names is written from where it now is, and its neighbour stays beside it', () => {
    expect(followMoves(TEMPLATE, '/s/components/pages/blogPost.tsx', moves)).toBe(
      TEMPLATE.replace("'../shared/layout.tsx'", "'../../shared/layout.tsx'"),
    )
  })

  test('a file that names it follows, with or without the ending, and nothing else changes', () => {
    expect(followMoves(HOME, '/s/components/pages/homePage.type.ts', moves)).toBe(
      HOME.replace("'./blogPost.type.ts'", "'./blog/blogPost.type.ts'"),
    )
    expect(
      followMoves(
        "import Post from '../pages/blogPost'\nimport x from './other'\nconst y = await import(\"../pages/blogPost.tsx\")\n",
        '/s/components/shared/list.tsx',
        moves,
      ),
    ).toBe(
      "import Post from '../pages/blog/blogPost'\nimport x from './other'\nconst y = await import(\"../pages/blog/blogPost.tsx\")\n",
    )
  })
})

describe('a TOML type’s kind is how it is used', () => {
  test('an element is a block type; one composed, with no template, is a composition', () => {
    const composed = new Set(['fields', 'landing'])
    const hasTemplate = (alias: string) => alias === 'landing'
    expect(kindByUse({ alias: 'hero', isElement: true }, composed, hasTemplate)).toBe('blocks')
    expect(kindByUse({ alias: 'fields', isElement: false }, composed, hasTemplate)).toBe(
      'compositions',
    )
    expect(kindByUse({ alias: 'landing', isElement: false }, composed, hasTemplate)).toBe('pages')
    expect(kindByUse({ alias: 'loose', isElement: false }, composed, hasTemplate)).toBe('pages')
  })
})

describe('the tree of types', () => {
  test('lists each kind with its folders and its types, a TOML type loose under the kind its use gives', async () => {
    const { listed } = await site()
    const tree = await listed()
    expect(tree.editable).toBe(true)
    expect(names(tree.kinds.pages)).toEqual([
      'blogPost',
      'fileFolder',
      'fileItem',
      'homePage',
      'legacy',
    ])
    expect(names(tree.kinds.blocks)).toEqual(['heroes/heroBlock', 'menu', 'menuItem', 'oldBlock'])
    expect(names(tree.kinds.compositions)).toEqual([
      'byline',
      'cacheFields',
      'oldFields',
      'seoFields',
    ])
    expect(tree.kinds.blocks.folders).toEqual(['heroes'])
    const movable = (alias: string) =>
      Object.values(tree.kinds)
        .flatMap((kind) => kind.items)
        .find((item) => item.alias === alias)?.movable
    expect([movable('blogPost'), movable('legacy')]).toEqual([true, false])
  })

  test('a folder made is one folder under components/, renamed and deleted there', async () => {
    const { h, send, listed, at } = await site()
    expect((await send(h, 'POST', '/tree-folders', { kind: 'pages', path: 'Blog' })).status).toBe(
      200,
    )
    expect(existsSync(at('components/pages/Blog'))).toBe(true)
    expect((await listed()).kinds.pages.folders).toEqual(['Blog'])
    expect((await listed()).kinds.blocks.folders).toEqual(['heroes'])

    const renamed = await send(h, 'PUT', '/tree-folders', {
      kind: 'pages',
      from: 'Blog',
      to: 'News',
    })
    expect(renamed.status).toBe(200)
    expect([
      existsSync(at('components/pages/Blog')),
      existsSync(at('components/pages/News')),
    ]).toEqual([false, true])
    expect((await send(h, 'DELETE', '/tree-folders', { kind: 'pages', path: 'News' })).status).toBe(
      200,
    )
    expect(existsSync(at('components/pages/News'))).toBe(false)
    expect((await send(h, 'POST', '/tree-folders', { kind: 'media', path: 'x' })).status).toBe(400)
    expect((await send(h, 'POST', '/tree-folders', { kind: 'pages', path: '../x' })).status).toBe(
      400,
    )
  })

  test('a type moved has its definition and its template there, its page still renders and the site still reads', async () => {
    const { h, send, listed, at, problems } = await site()
    const types = new ContentTypeRepository(h.server.db)
    const type = await types.byAlias('blogPost')
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type?.key },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Hello' }],
      variants: [{ culture: null, segment: null, name: 'Hello' }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
    const visit = () => h.server.fetch(new Request('http://localhost/'))
    expect(await (await visit()).text()).toContain('Post: Hello')

    const moved = await send(h, 'POST', '/tree-move', { alias: 'blogPost', folder: 'blog/posts' })
    expect(moved.status).toBe(200)
    expect(existsSync(at('components/pages/blogPost.type.ts'))).toBe(false)
    expect(existsSync(at('components/pages/blogPost.tsx'))).toBe(false)
    // The definition's own lines are as they were written, but for what it imports.
    expect(readFileSync(at('components/pages/blog/posts/blogPost.type.ts'), 'utf8')).toBe(
      BLOG_POST.replace(
        "'../compositions/byline.type.ts'",
        "'../../../compositions/byline.type.ts'",
      ),
    )
    expect(readFileSync(at('components/pages/blog/posts/blogPost.tsx'), 'utf8')).toBe(
      TEMPLATE.replace("'../shared/layout.tsx'", "'../../../shared/layout.tsx'"),
    )
    expect(readFileSync(at('components/pages/homePage.type.ts'), 'utf8')).toContain(
      "from './blog/posts/blogPost.type.ts'",
    )
    expect(problems()).toEqual([])
    expect(names((await listed()).kinds.pages)).toContain('blog/posts/blogPost')
    expect(await (await visit()).text()).toContain('Post: Hello')

    // The database's folder is the file's, so a later save writes it where it is.
    const tree = await h.json<{ items: { name: string; isFolder: boolean }[] }>(
      `${V1}/tree/document-type/root?take=50`,
    )
    expect(tree.items.filter((item) => item.isFolder).map((item) => item.name)).toContain('blog')
    const saved = await h.json<Record<string, unknown>>(`${V1}/document-type/${type?.key}`)
    expect(
      (await h.put(`${V1}/document-type/${type?.key}`, { ...saved, name: 'Post' })).status,
    ).toBe(200)
    expect(readFileSync(at('components/pages/blog/posts/blogPost.type.ts'), 'utf8')).toContain(
      "name: 'Post'",
    )
    expect(existsSync(at('components/pages/blogPost.type.ts'))).toBe(false)

    const back = await send(h, 'POST', '/tree-move', { alias: 'blogPost', folder: '' })
    expect(back.status).toBe(200)
    expect(readFileSync(at('components/pages/blogPost.tsx'), 'utf8')).toBe(TEMPLATE)
  })

  test('a folder renamed takes its types, and what names them follows', async () => {
    const { h, send, at, problems, listed } = await site()
    await send(h, 'POST', '/tree-move', { alias: 'blogPost', folder: 'blog' })
    const renamed = await send(h, 'PUT', '/tree-folders', {
      kind: 'pages',
      from: 'blog',
      to: 'news',
    })
    expect(renamed.status).toBe(200)
    expect(existsSync(at('components/pages/blog'))).toBe(false)
    expect(existsSync(at('components/pages/news/blogPost.tsx'))).toBe(true)
    expect(readFileSync(at('components/pages/homePage.type.ts'), 'utf8')).toContain(
      "from './news/blogPost.type.ts'",
    )
    expect(problems()).toEqual([])
    expect(names((await listed()).kinds.pages)).toContain('news/blogPost')
  })

  test('a folder holding types is not deleted, a TOML type is not moved, and a file in the way stops a move', async () => {
    const { h, send, at } = await site()
    const kept = await send(h, 'DELETE', '/tree-folders', { kind: 'blocks', path: 'heroes' })
    expect(kept.status).toBe(409)
    expect(existsSync(at('components/blocks/heroes/heroBlock.type.ts'))).toBe(true)
    expect((await send(h, 'POST', '/tree-move', { alias: 'legacy', folder: 'blog' })).status).toBe(
      404,
    )
    mkdirSync(at('components/pages/blog'))
    writeFileSync(at('components/pages/blog/blogPost.tsx'), 'export default () => null\n')
    const clash = await send(h, 'POST', '/tree-move', { alias: 'blogPost', folder: 'blog' })
    expect(clash.status).toBe(409)
    expect(existsSync(at('components/pages/blogPost.type.ts'))).toBe(true)
  })

  test('a block type goes to a folder of block types only: a folder is its kind’s', async () => {
    const { h, send, at } = await site()
    await send(h, 'POST', '/tree-folders', { kind: 'pages', path: 'blog' })
    expect(
      (await send(h, 'POST', '/tree-move', { alias: 'heroBlock', folder: 'blog' })).status,
    ).toBe(200)
    expect(existsSync(at('components/blocks/blog/heroBlock.type.ts'))).toBe(true)
    expect(existsSync(at('components/pages/blog/heroBlock.type.ts'))).toBe(false)
  })
})

describe('Code lists shared components', () => {
  test('and no type’s files: the three folders are left out at the top, and still read by path', async () => {
    const { h } = await site()
    const root = await h.json<{ items: { name: string }[] }>(`${V1}/tree/partial-view/root?take=50`)
    expect(root.items.map((item) => item.name)).toEqual(['shared'])
    const inside = await h.json<{ items: { name: string }[] }>(
      `${V1}/tree/partial-view/children?parentPath=${encodeURIComponent('/shared')}&take=50`,
    )
    expect(inside.items.map((item) => item.name)).toEqual(['layout.tsx'])
    const template = await h.call(`${V1}/partial-view/${encodeURIComponent('/pages/blogPost.tsx')}`)
    expect(template.status).toBe(200)
  })
})

describe('where nothing may change, the tree lists and offers nothing', () => {
  test('code locked', async () => {
    const { h, send, listed, at } = await site({ code: 'locked' })
    const tree = await listed()
    expect(tree.editable).toBe(false)
    expect(names(tree.kinds.pages)).toContain('blogPost')
    expect((await send(h, 'POST', '/tree-folders', { kind: 'pages', path: 'blog' })).status).toBe(
      403,
    )
    expect(
      (await send(h, 'POST', '/tree-move', { alias: 'blogPost', folder: 'blog' })).status,
    ).toBe(403)
    expect(existsSync(at('components/pages/blog'))).toBe(false)
  })

  test('types kept with the site’s files', async () => {
    const { listed } = await site({ schemaWritable: false })
    expect((await listed()).editable).toBe(false)
  })

  test('Structure without Code, and neither', async () => {
    const { h, send, listed } = await site()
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
    await h.post(
      `${V1}/user-group`,
      group('modellers', [SECTION_ALIASES.content, SECTION_ALIASES.structure]),
    )
    await h.post(`${V1}/user-group`, group('readers', [SECTION_ALIASES.content]))
    const modeller = await signInAsGroup(h, 'modellers')
    const tree = await listed(modeller)
    expect(tree.editable).toBe(false)
    expect(names(tree.kinds.pages)).toContain('blogPost')
    expect(
      (await send(modeller, 'POST', '/tree-move', { alias: 'blogPost', folder: 'blog' })).status,
    ).toBe(403)
    expect((await send(await signInAsGroup(h, 'readers'), 'GET', '')).status).toBe(403)
  })

  test('in a workspace a move is its own, until the merge; a person’s own goes to Shared', async () => {
    const { h, send, listed, at, problems } = await site({ workspaces: true })
    const made = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Sale' })
    const workspace = ((await made.json()) as { key: string }).key
    expect((await listed(h, workspace)).editable).toBe(true)
    // An empty folder has no file to hold it in a workspace: one is made by moving a type in.
    const empty = await send(h, 'POST', '/tree-folders', { kind: 'pages', path: 'blog' }, workspace)
    expect(empty.status).toBe(400)
    const moved = await send(
      h,
      'POST',
      '/tree-move',
      { alias: 'blogPost', folder: 'blog' },
      workspace,
    )
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(existsSync(at('components/pages/blogPost.type.ts'))).toBe(true)
    expect(names((await listed(h, workspace)).kinds.pages)).toContain('blog/blogPost')
    expect(names((await listed()).kinds.pages)).toContain('blogPost')
    const id = (await new WorkspaceRepository(h.server.db).byKey(workspace))?.id as number
    const own = await new WorkspaceFileRepository(h.server.db).files(id)
    expect(own.has('components/pages/blogPost.type.ts')).toBe(false)
    expect(own.get('components/pages/blog/blogPost.type.ts')).toBe(
      BLOG_POST.replace("'../compositions/byline.type.ts'", "'../../compositions/byline.type.ts'"),
    )
    expect(own.get('components/pages/homePage.type.ts')).toContain("from './blog/blogPost.type.ts'")

    const merged = await h.post(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}/merge`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(existsSync(at('components/pages/blogPost.type.ts'))).toBe(false)
    expect(existsSync(at('components/pages/blog/blogPost.type.ts'))).toBe(true)
    expect(existsSync(at('components/pages/blog/blogPost.tsx'))).toBe(true)
    expect(problems()).toEqual([])

    expect((await listed(h, 'mine')).editable).toBe(true)
    const mine = await send(h, 'POST', '/tree-folders', { kind: 'pages', path: 'news' }, 'mine')
    expect(mine.status).toBe(200)
    expect(existsSync(at('components/pages/news'))).toBe(true)
  }, 30_000)
})
