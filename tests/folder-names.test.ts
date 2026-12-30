/** Story 1004: a folder of types, forms or workflows may have any name a folder can have. */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, DataTypeRepository, FolderRepository } from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  folderNameFindings,
  schemaFilesIn,
  schemaPathOf,
  syncSchemaDirectory,
} from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`

/** A space, accents, a dot, other scripts, combining marks, and what code and addresses give a meaning to. */
const NAMES = [
  'La lb',
  'Pæ',
  'Rf.g',
  '日本語',
  'हिन्दी',
  "O'Brien & Co (old) #1, 100%",
  '[draft] {x} $1 ~ @a+b;c=d!',
]
/** An accent written as a letter and a mark, as a folder made outside the back office may be. */
const APART = 'Cafe\u0301'

const view = (says: string) =>
  `export default ({ model }: any) => <html><body><h1>${says}: {model.name}</h1></body></html>\n`
const page = (alias: string) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = pageType({\n  name: '${alias}',\n  allowAtRoot: true,\n  properties: { title: { type: textstring, name: 'Title' } },\n})\n`
const CUSTOMER = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const customer = memberType({
  name: 'Customer',
  properties: { nickname: { type: textstring, name: 'Nickname' } },
})
`
const HERO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const hero = blockType({
  name: 'Hero',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`
const BLOCKS = `import { dataType } from '@crombolo/crombolo/schema'
import { hero } from '../content-types/hero.type.ts'

export const pageBlocks = dataType({
  name: 'Page blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: hero }],
})
`
const PHOTO = `import { mediaType } from '@crombolo/crombolo/schema'

export const photo = mediaType({ name: 'Photo' })
`

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const temp = () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'folder-names-'))
  roots.push(root)
  return root
}

async function site(files: Record<string, string> = {}, dir = temp()) {
  roots.push(dir)
  const root = writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS, ...files })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  /** Sends it, expecting `status`, and gives back the key it made. */
  const done = async (status: number, ...asked: Parameters<typeof send>) => {
    const answer = await send(...asked)
    const what = JSON.stringify(asked.slice(0, 3)).slice(0, 300)
    expect([what, answer.status, await answer.clone().text()]).toEqual([
      what,
      status,
      expect.any(String),
    ])
    return answer.headers.get('umb-generated-resource') as string
  }
  const types = (kind: 'document' | 'media' | 'member' = 'document') =>
    new ContentTypeRepository(h.server.db, { kind })
  const typeKey = async (alias: string) => (await types().byAlias(alias))?.key as string
  const made = (alias: string, more: Record<string, unknown> = {}) => ({
    alias,
    name: alias,
    icon: 'icon-document',
    description: null,
    allowedAsRoot: true,
    variesByCulture: false,
    variesBySegment: false,
    isElement: false,
    allowedInLibrary: false,
    collection: null,
    cleanup: {
      preventCleanup: false,
      keepAllVersionsNewerThanDays: null,
      keepLatestVersionPerDayForDays: null,
    },
    properties: [],
    containers: [],
    compositions: [],
    allowedDocumentTypes: [],
    allowedTemplates: [],
    defaultTemplate: null,
    parent: null,
    ...more,
  })
  const workspace = async () =>
    ((await (await send('POST', `${API}/workspaces`, { name: 'Work' })).json()) as { key: string })
      .key
  const publish = (key: string) => send('POST', `${API}/workspaces/${key}/publish`, {})
  const visit = async (path: string) => {
    const answer = await h.server.fetch(new Request(`http://localhost${path}`))
    return [answer.status, await answer.text()] as const
  }
  /** A page of the type, published. */
  const live = async (alias: string, name: string) => {
    const key = await done(201, 'POST', `${V1}/document`, {
      documentType: { id: await typeKey(alias) },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    await done(200, 'PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
  }
  const template = async (alias: string) =>
    (
      await h.json<{ defaultTemplate: { id: string } | null }>(
        `${V1}/document-type/${await typeKey(alias)}`,
      )
    ).defaultTemplate
  const at = (path: string) => join(root, path)
  const problems = () =>
    loadSchemaDirectory(at('schema'), { componentsDir: at('components') }).problems
  return {
    h,
    root,
    at,
    done,
    send,
    types,
    typeKey,
    made,
    workspace,
    publish,
    visit,
    live,
    template,
    problems,
  }
}

describe(`a member type in a folder (${dialectUnderTest})`, () => {
  for (const name of ['La lb', 'Pæ', APART])
    test(`"${name}" is still there when a workspace is published`, async () => {
      const s = await site({ [`schema/member-types/${name}/customer.type.ts`]: CUSTOMER })
      const customer = (await s.types('member').byAlias('customer'))?.key as string
      await s.done(201, 'POST', `${V1}/member`, {
        memberType: { id: customer },
        email: 'ada@example.test',
        username: 'ada',
        password: 'correct-horse-battery',
        isApproved: true,
        groups: [],
        values: [],
        variants: [{ culture: null, segment: null, name: 'Ada' }],
      })
      const work = await s.workspace()
      await s.done(201, 'POST', `${V1}/document-type`, s.made('offer'), work)
      const published = await s.publish(work)
      expect([published.status, await published.clone().text()]).toEqual([200, expect.any(String)])
      expect((await s.send('GET', `${V1}/member-type/${customer}`)).status).toBe(200)
      expect((await s.types().byAlias('offer'))?.alias).toBe('offer')
      expect(existsSync(s.at(`schema/member-types/${name}/customer.type.ts`))).toBe(true)
    }, 60_000)

  test('none is retired by a publish, in a folder of any name', async () => {
    const s = await site({ [`schema/member-types/${NAMES[5]}/customer.type.ts`]: CUSTOMER })
    const customer = (await s.types('member').byAlias('customer'))?.key as string
    const work = await s.workspace()
    await s.done(201, 'POST', `${V1}/document-type`, s.made('offer'), work)
    expect((await s.publish(work)).status).toBe(200)
    expect((await s.send('GET', `${V1}/member-type/${customer}`)).status).toBe(200)
  }, 60_000)
})

describe(`a page type in a folder (${dialectUnderTest})`, () => {
  for (const name of ['Rb rc', 'Ræ', 'Rf.g', APART])
    test(`"${name}" gets its template from a workspace, and its pages are shown`, async () => {
      const s = await site({ [`components/content-types/${name}/news.type.ts`]: page('news') })
      const work = await s.workspace()
      await s.done(
        201,
        'POST',
        `${V1}/template`,
        { name: 'News', alias: 'news', content: view('News') },
        work,
      )
      expect((await s.publish(work)).status).toBe(200)
      expect(existsSync(s.at(`components/content-types/${name}/news.tsx`))).toBe(true)
      expect(await s.template('news')).not.toBeNull()
      await s.live('news', 'First')
      const [status, text] = await s.visit('/')
      expect([status, text]).toEqual([200, expect.stringContaining('<h1>News: First</h1>')])
    }, 60_000)

  test('a page is shown in a folder of any name, its type and template imported from there', async () => {
    for (const name of NAMES) {
      const alias = 'news'
      const s = await site({
        [`components/content-types/${name}/news.type.ts`]: page(alias),
        [`components/content-types/${name}/news.tsx`]: `import { news } from './news.type.ts'\nvoid news\n${view('News')}`,
      })
      await s.live(alias, 'First')
      const [status, text] = await s.visit('/')
      expect([name, status, text]).toEqual([
        name,
        200,
        expect.stringContaining('<h1>News: First</h1>'),
      ])
    }
  }, 120_000)
})

test(`a page's own parts are drawn from a folder of any name (${dialectUnderTest})`, async () => {
  for (const name of NAMES) {
    const s = await site({
      [`components/content-types/${name}/news.type.ts`]: page('news'),
      [`components/content-types/${name}/news.tsx`]:
        "import Counter from './counter.tsx'\nimport Greeting from './greeting.tsx'\nexport default () => <html><body><Counter start={2} /><Greeting /></body></html>\n",
      [`components/content-types/${name}/counter.tsx`]:
        '\'use client\'\nexport default function Counter({ start }: { start: number }) {\n  return <button type="button">Count {start}</button>\n}\n',
      [`components/content-types/${name}/greeting.tsx`]:
        "'use deferred'\nexport default function Greeting() {\n  return <p>For you</p>\n}\n",
    })
    await s.live('news', 'First')
    const [status, text] = await s.visit('/')
    expect([name, status]).toEqual([name, 200])
    const address = (found: RegExp) => (found.exec(text)?.[1] ?? '').replaceAll('&amp;', '&')
    expect([name, ...(await s.visit(address(/"(\/crombolo\/deferred\?d=[^"]+)"/)))]).toEqual([
      name,
      200,
      expect.stringContaining('<p>For you</p>'),
    ])
    const manifest = JSON.parse(
      (await s.visit(address(/content="(\/crombolo\/islands\/[0-9a-f]{16}\/manifest\.json)"/)))[1],
    ) as { modules: Record<string, string> }
    const counter = manifest.modules[`content-types/${name}/counter.tsx`]
    expect([name, counter]).toEqual([name, expect.any(String)])
    expect([name, ...(await s.visit(counter as string))]).toEqual([
      name,
      200,
      expect.stringContaining('Count'),
    ])
  }
}, 180_000)

describe('what reads the files', () => {
  test('finds a definition and a template in a folder of any name', () => {
    const root = temp()
    for (const name of [...NAMES, APART])
      writeFiles(root, {
        [`schema/member-types/${name}/customer.type.ts`]: CUSTOMER,
        [`components/content-types/${name}/deep er/news.tsx`]: '',
      })
    expect([...schemaFilesIn(join(root, 'schema')).keys()].sort()).toEqual(
      [...NAMES, APART].map((name) => `member-types/${name}/customer.type.ts`).sort(),
    )
    for (const name of [...NAMES, APART]) {
      const one = writeFiles(temp(), { [`content-types/${name}/news.tsx`]: '' })
      expect(templatesIn(one, 'type').get('news')).toBe(`content-types/${name}/news`)
    }
  })

  test('takes no path out of its folder', () => {
    for (const path of [
      'member-types/../schema.ts/x.type.ts',
      'member-types/./x.type.ts',
      'member-types/a\0b/x.type.ts',
      'member-types/.git/x.type.ts',
      '../member-types/x.type.ts',
    ])
      expect([path, schemaPathOf(path)]).toEqual([path, undefined])
  })
})

describe(`folders of the tree (${dialectUnderTest})`, () => {
  test('are made, moved into and renamed, by any name, the files and the database agreeing', async () => {
    const s = await site({
      'components/content-types/hero.type.ts': HERO,
      'components/content-types/news.type.ts': page('news'),
      'components/content-types/news.tsx': `import { news } from './news.type.ts'\nvoid news\n${view('News')}`,
      'components/data-types/pageBlocks.type.ts': BLOCKS,
      'components/media-types/photo.type.ts': PHOTO,
      'schema/member-types/customer.type.ts': CUSTOMER,
    })
    await s.live('news', 'First')
    let last = ''
    for (const name of NAMES) {
      const within = `${name}/${name}`
      for (const kind of ['pages', 'data', 'media', 'member'])
        await s.done(200, 'POST', `${API}/types/tree-folders`, { kind, path: within })
      for (const asked of [
        { alias: 'news' },
        { alias: 'hero' },
        { of: 'data', alias: 'pageBlocks' },
        { of: 'media', alias: 'photo' },
        { of: 'member', alias: 'customer' },
      ])
        await s.done(200, 'POST', `${API}/types/tree-move`, { ...asked, folder: within })
      last = `${name} 2`
      await s.done(200, 'PUT', `${API}/types/tree-folders`, { kind: 'pages', from: name, to: last })
      expect([name, s.problems()]).toEqual([name, []])
      expect(existsSync(s.at(`components/content-types/${last}/${name}/news.tsx`))).toBe(true)
      expect(existsSync(s.at(`schema/member-types/${within}/customer.type.ts`))).toBe(true)
      const [status, text] = await s.visit('/')
      expect([name, status, text]).toEqual([
        name,
        200,
        expect.stringContaining('<h1>News: First</h1>'),
      ])
      const folders = new FolderRepository(
        s.h.server.db,
        ObjectTypes.DocumentTypeContainer,
        ObjectTypes.DocumentType,
      )
      expect(await folders.pathOf(await s.typeKey('news'))).toEqual([last, name])
      const blocks = await new DataTypeRepository(s.h.server.db).byAlias('pageBlocks')
      const dataFolders = new FolderRepository(
        s.h.server.db,
        ObjectTypes.DataTypeContainer,
        ObjectTypes.DataType,
      )
      expect(await dataFolders.pathOf(blocks?.key as string)).toEqual([name, name])
    }
  }, 180_000)

  test('of forms and workflows take any name', async () => {
    const s = await site(
      Object.fromEntries(
        NAMES.map((_, i) => [`components/content-types/news${i}.type.ts`, page(`news${i}`)]),
      ),
    )
    for (const name of NAMES) {
      await s.done(200, 'POST', `${API}/forms/tree-folders`, { path: name })
      expect(existsSync(s.at(`components/forms/${name}`))).toBe(true)
    }
    for (const [i, name] of NAMES.entries()) {
      const alias = `signOff${i}`
      await s.done(200, 'PUT', `${API}/approvals/workflows/${alias}`, {
        workflow: {
          alias,
          name: alias,
          appliesTo: { branches: [], contentTypes: [`news${i}`] },
          onChange: 'restart',
          stages: [
            {
              alias: 'edit',
              name: 'Edit',
              approvers: ['editor'],
              next: [],
              position: { x: 0, y: 0 },
            },
          ],
        },
        folder: name,
      })
      expect(existsSync(s.at(`components/workflows/${name}/${alias}.ts`))).toBe(true)
      expect([name, s.problems()]).toEqual([name, []])
    }
  }, 60_000)
})

/** Names no folder can have, or that not every computer can hold. */
const REFUSED = [
  '',
  ' ',
  '.',
  '..',
  '../out',
  'a/../b',
  'a//b',
  'a\\b',
  '.hidden',
  'ends.',
  'a\u0000b',
  'a\nb',
  'a\u202eb',
  'what?',
  'a:b',
  'a*b',
  'a"b',
  'a<b',
  'a|b',
  'con',
  'LPT1.old',
  'node_modules',
  'x'.repeat(256),
  '日'.repeat(86),
]

describe(`a folder's name (${dialectUnderTest})`, () => {
  test('is refused where it is given, with why, and nothing is made', async () => {
    const s = await site({ 'components/content-types/news.type.ts': page('news') })
    const folder = await s.done(201, 'POST', `${V1}/document-type/folder`, {
      name: 'Kept',
      parent: null,
    })
    for (const name of REFUSED) {
      const said = async (answer: Response, field: 'detail' | 'message') => {
        const body = (await answer.json().catch(() => ({}))) as Record<string, string>
        expect([name, answer.status, body[field]]).toEqual([name, 400, expect.stringMatching(/\w/)])
      }
      await said(
        await s.send('POST', `${API}/types/tree-folders`, { kind: 'pages', path: name }),
        'message',
      )
      await said(await s.send('POST', `${API}/forms/tree-folders`, { path: name }), 'message')
      if (name.trim() !== '')
        await said(
          await s.send('POST', `${API}/types/tree-move`, { alias: 'news', folder: name }),
          'message',
        )
      for (const area of ['document-type', 'media-type', 'member-type', 'data-type'])
        await said(await s.send('POST', `${V1}/${area}/folder`, { name, parent: null }), 'detail')
      await said(await s.send('PUT', `${V1}/document-type/folder/${folder}`, { name }), 'detail')
    }
    expect(readdirSync(s.at('components/content-types'))).toEqual(['news.type.ts'])
    expect(readdirSync(s.at('components')).sort()).toEqual(['content-types'])
  }, 120_000)

  test('a new type is refused in one, not put at the top', async () => {
    const s = await site()
    await s.done(
      400,
      'POST',
      `${V1}/document-type`,
      s.made('promo', { crombolo: { kind: 'page', folder: '../out' } }),
    )
    expect(await s.typeKey('promo')).toBeUndefined()
  })

  test('that differs from another by case, or by how an accent is written, is refused beside it', async () => {
    const s = await site({
      'components/content-types/Café/news.type.ts': page('news'),
      'components/content-types/Other/more.type.ts': page('more'),
    })
    for (const path of ['café', APART, 'CAFÉ/deeper'])
      await s.done(409, 'POST', `${API}/types/tree-folders`, { kind: 'pages', path })
    await s.done(409, 'PUT', `${API}/types/tree-folders`, {
      kind: 'pages',
      from: 'Other',
      to: 'café',
    })
    for (const name of ['café', APART])
      await s.done(400, 'POST', `${V1}/document-type/folder`, { name, parent: null })
    await s.done(200, 'PUT', `${API}/types/tree-folders`, {
      kind: 'pages',
      from: 'Café',
      to: 'café',
    })
    expect(readdirSync(s.at('components/content-types')).sort()).toEqual(['Other', 'café'])
  })

  test('is kept with its accents written one way', async () => {
    const s = await site()
    await s.done(200, 'POST', `${API}/types/tree-folders`, { kind: 'pages', path: APART })
    expect(readdirSync(s.at('components/content-types'))).toEqual([APART.normalize('NFC')])
  })
})

describe(`folders of the Management API (${dialectUnderTest})`, () => {
  test('hold a new type of each kind, whose file is in the folder', async () => {
    const s = await site()
    for (const [i, name] of NAMES.entries()) {
      for (const [area, dir] of [
        ['document-type', 'components/content-types'],
        ['media-type', 'components/media-types'],
        ['member-type', 'schema/member-types'],
      ] as const) {
        const folder = await s.done(201, 'POST', `${V1}/${area}/folder`, { name, parent: null })
        const alias = `made${i}${dir.length}`
        const key = await s.done(
          201,
          'POST',
          `${V1}/${area}`,
          s.made(alias, { parent: { id: folder } }),
        )
        expect(existsSync(s.at(`${dir}/${name}/${alias}.type.ts`))).toBe(true)
        await s.done(200, 'PUT', `${V1}/${area}/folder/${folder}`, { name: `${name} 2` })
        expect(readFileSync(s.at(`${dir}/${name} 2/${alias}.type.ts`), 'utf8')).toContain(alias)
        expect((await s.send('GET', `${V1}/${area}/${key}`)).status).toBe(200)
      }
      expect([name, s.problems()]).toEqual([name, []])
    }
  }, 180_000)
})

describe(`a type's changes in a folder (${dialectUnderTest})`, () => {
  test('are published from a workspace, undone, exported and taken by another site', async () => {
    for (const name of [NAMES[0], NAMES[1], NAMES[5]] as string[]) {
      const files = {
        [`components/content-types/${name}/news.type.ts`]: page('news'),
        [`components/content-types/${name}/news.tsx`]: view('News'),
        [`schema/member-types/${name}/customer.type.ts`]: CUSTOMER,
      }
      const s = await site(files)
      const work = await s.workspace()
      const place = { crombolo: { kind: 'page', folder: name } }
      await s.done(201, 'POST', `${V1}/document-type`, s.made('offer', place), work)
      expect((await s.publish(work)).status).toBe(200)
      expect(existsSync(s.at(`components/content-types/${name}/offer.type.ts`))).toBe(true)
      const { items } = await s.h.json<{ items: Array<{ id: string | number }> }>(`${API}/changes`)
      await s.done(200, 'POST', `${API}/changes/${items[0]?.id}/revert`, {})
      expect(existsSync(s.at(`components/content-types/${name}/offer.type.ts`))).toBe(false)
      expect(await s.typeKey('news')).toBeDefined()
      expect((await s.types('member').byAlias('customer'))?.alias).toBe('customer')

      const zip = await s.send('GET', `${API}/schema-transfer/export`)
      expect(zip.status).toBe(200)
      const there = await site()
      const sent = await there.h.call(`${API}/schema-transfer/import?name=schema.zip`, {
        method: 'POST',
        body: await zip.arrayBuffer(),
      })
      expect([sent.status, await sent.clone().text()]).toEqual([200, expect.any(String)])
      await there.done(200, 'POST', `${API}/schema-transfer/import/apply`, {})
      expect(existsSync(there.at(`schema/member-types/${name}/customer.type.ts`))).toBe(true)
      expect((await there.types('member').byAlias('customer'))?.alias).toBe('customer')
    }
  }, 180_000)
})

describe(`what is on a site already (${dialectUnderTest})`, () => {
  test('a folder whose name is refused now is still read, and takes a new type', async () => {
    aboutMain('1119')
    const s = await site({
      'components/content-types/What?/news.type.ts': page('news'),
      'components/content-types/What?/news.tsx': view('News'),
      'components/content-types/what?/more.type.ts': page('more'),
    })
    await s.live('news', 'First')
    // Bun loads no module from a path with a ? in it, so its template waits for the rename.
    expect((await s.visit('/'))[0]).toBe(404)
    await s.done(
      201,
      'POST',
      `${V1}/document-type`,
      s.made('promo', { crombolo: { kind: 'page', folder: 'What?' } }),
    )
    expect(existsSync(s.at('components/content-types/What?/promo.type.ts'))).toBe(true)
    await s.done(200, 'PUT', `${API}/types/tree-folders`, {
      kind: 'pages',
      from: 'What?',
      to: 'What',
    })
    expect(existsSync(s.at('components/content-types/What/news.tsx'))).toBe(true)
    expect((await s.visit('/'))[0]).toBe(200)
  })

  test('a file no path can name is said, and a publish never takes its type for deleted', async () => {
    const s = await site({ 'components/content-types/a\\b/news.type.ts': page('news') })
    const { schemaDir, componentsDir } = {
      schemaDir: s.at('schema'),
      componentsDir: s.at('components'),
    }
    const file = 'components/content-types/a\\b/news.type.ts'
    expect(folderNameFindings({ schemaDir, componentsDir }).passedOver).toEqual([file])
    const work = await s.workspace()
    await s.done(201, 'POST', `${V1}/document-type`, s.made('offer'), work)
    const published = await s.publish(work)
    expect([published.status, await published.text()]).toEqual([
      409,
      expect.stringContaining('Rename it'),
    ])
    const news = await s.typeKey('news')
    expect(news).toBeDefined()
    await s.done(200, 'PUT', `${API}/types/tree-folders`, {
      kind: 'pages',
      from: 'a\\b',
      to: 'a b',
    })
    expect((await s.publish(work)).status).toBe(200)
    expect(await s.typeKey('news')).toBe(news)
  }, 60_000)

  test('`crombolo types check` says both, and two folders that are one on some computers', () => {
    const local = localSite('folder-names')
    roots.push(local.dir)
    writeFiles(local.dir, {
      'components/content-types/Shop/one.type.ts': page('one'),
      'components/content-types/shop/two.type.ts': page('two'),
    })
    const fine = cli(local, ['types', 'check', '--static'])
    expect(fine.out).toContain(
      'components/content-types/Shop and components/content-types/shop are one folder on macOS and Windows',
    )
    writeFiles(local.dir, { 'components/content-types/a\\b/three.type.ts': page('three') })
    const run = cli(local, ['types', 'check', '--static'])
    expect([run.code, run.out]).toEqual([
      20,
      expect.stringContaining('components/content-types/a\\b/three.type.ts is passed over'),
    ])
  }, 120_000)
})

describe(`a folder renamed by its case alone, through the Management API (${dialectUnderTest})`, () => {
  /** Where a disk that takes case for nothing is, if this computer has one here. */
  const anyCase = () => {
    for (const under of ['output', '.scaffolds']) {
      const at = join(process.cwd(), under)
      mkdirSync(at, { recursive: true })
      const dir = mkdtempSync(join(at, 'Folder-Names-'))
      if (existsSync(dir.toLowerCase().replace(at.toLowerCase(), at))) return dir
      rmSync(dir, { recursive: true })
    }
  }
  test('has its new name on disk, and keeps it at the next sync', async () => {
    const s = await site(
      {
        'components/content-types/Shop/Old/offer.type.ts': page('offer'),
        'components/content-types/Shop/Old/offer.tsx': view('Offer'),
      },
      anyCase(),
    )
    const tree = async (parent?: string) =>
      (
        await s.h.json<{ items: Array<{ id: string; name: string; isFolder: boolean }> }>(
          `${V1}/tree/document-type/${parent ? `children?parentId=${parent}&` : 'root?'}skip=0&take=100`,
        )
      ).items.filter((one) => one.isFolder)
    const shop = (await tree()).find((one) => one.name === 'Shop')?.id as string
    const old = (await tree(shop)).find((one) => one.name === 'Old')?.id as string
    await s.done(200, 'PUT', `${V1}/document-type/folder/${old}`, { name: 'old' })
    await s.done(200, 'PUT', `${V1}/document-type/folder/${shop}`, { name: 'shop' })
    const types = s.at('components/content-types')
    expect(readdirSync(types)).toContain('shop')
    expect(readdirSync(join(types, 'shop'))).toContain('old')
    expect(readFileSync(join(types, 'shop/old/offer.type.ts'), 'utf8')).toContain('offer')
    await syncSchemaDirectory(s.h.server.db, s.h.server.config, {
      nodeId: 'test',
      revision: s.h.server.config.schemaRevision,
    })
    expect((await tree(shop)).map((one) => one.name)).toEqual(['old'])
    expect((await tree()).map((one) => one.name)).toContain('shop')
    expect((await tree()).map((one) => one.name)).not.toContain('Shop')
  })
})
