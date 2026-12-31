/** Story 1167: a workspace's trees have Main's folders, and a page made in one its languages. */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const API = `${BACKOFFICE}/crombolo/api`
const open: OperationsSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const LOCALISED = {
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
}

async function site(files: Record<string, string> = {}) {
  const s = await operationsSite({ files })
  open.push(s)
  const { siteDir } = s.h.server.config
  const folder = (path: string) => mkdirSync(join(siteDir, path), { recursive: true })
  return { s, siteDir, folder }
}

interface Entry {
  path: string
  isFolder: boolean
  hasChildren: boolean
}

describe(`a workspace shows what Main does (${dialectUnderTest}, story 1167)`, () => {
  test('its trees of types have Main’s empty folders, which are renamed and deleted in Main', async () => {
    const { s, siteDir, folder } = await site()
    for (const path of ['content-types/news/old', 'media-types/films', 'data-types/lists'])
      folder(`components/${path}`)
    const w = await s.opened()
    type Rows = Record<string, { folders: string[] }>
    const listed = async (workspace?: string) => {
      const { kinds, rows } = await s.read<{ kinds: Rows; rows: Rows }>(`${API}/types`, workspace)
      return [kinds.pages, rows.media, rows.data].map((row) => row?.folders)
    }
    const main = await listed()
    expect(main).toEqual([expect.arrayContaining(['news', 'news/old']), ['films'], ['lists']])
    expect(await listed(w)).toEqual(main)
    const folders = `${API}/types/tree-folders`
    await s.refused('in Main', 'PUT', folders, { kind: 'data', from: 'lists', to: 'sets' }, w)
    await s.refused('in Main', 'DELETE', folders, { kind: 'pages', path: 'news/old' }, w)
    expect(await listed(w)).toEqual(main)
    await s.ok('DELETE', folders, { kind: 'data', path: 'lists' })
    expect((await listed(w))[2]).toEqual([])
    expect(existsSync(join(siteDir, 'components/data-types/lists'))).toBe(false)
  })

  test('a type is moved into one there, and a folder it renames leaves none behind', async () => {
    const { s, folder } = await site()
    folder('components/content-types/news')
    const w = await s.opened()
    const pages = async () =>
      (
        await s.read<{
          kinds: {
            pages: {
              folders: string[]
              items: { alias: string; folder: string; movable: boolean }[]
            }
          }
        }>(`${API}/types`, w)
      ).kinds.pages
    const alias = (await pages()).items.find((item) => item.movable)?.alias
    await s.ok('POST', `${API}/types/tree-move`, { of: 'pages', alias, folder: 'news' }, w)
    expect((await pages()).items.find((item) => item.alias === alias)?.folder).toBe('news')
    await s.publishing(w)
    folder('components/content-types/news/old')
    const again = await s.opened()
    await s.ok(
      'PUT',
      `${API}/types/tree-folders`,
      { kind: 'pages', from: 'news', to: 'stories' },
      again,
    )
    const { kinds } = await s.read<{ kinds: { pages: { folders: string[] } } }>(
      `${API}/types`,
      again,
    )
    expect(kinds.pages.folders).toContain('stories')
    expect(kinds.pages.folders.filter((path) => path.startsWith('news'))).toEqual([])
  })

  test('so do its forms, actions, routes and middleware', async () => {
    const { s, folder } = await site()
    for (const kind of ['forms', 'actions', 'routes', 'middleware'])
      folder(`components/${kind}/later`)
    const w = await s.opened()
    for (const kind of ['forms', 'actions', 'routes', 'middleware'])
      for (const place of [undefined, w])
        expect([
          kind,
          (await s.read<{ folders: string[] }>(`${API}/${kind}`, place)).folders,
        ]).toEqual([kind, expect.arrayContaining(['later'])])
    await s.refused('in Main', 'DELETE', `${API}/forms/tree-folders`, { path: 'later' }, w)
  })

  test('a folder of forms isn’t made there with nothing in it', async () => {
    const { s } = await site()
    const w = await s.opened()
    const folders = async () =>
      (await s.read<{ folders: string[]; foldersMade?: boolean }>(`${API}/forms`, w)).folders
    await s.refused('made in Main', 'POST', `${API}/forms/tree-folders`, { path: 'new' }, w)
    expect(await folders()).toEqual([])
    const { foldersMade } = await s.read<{ foldersMade?: boolean }>(`${API}/forms`, w)
    expect(foldersMade).toBe(false)
    expect((await s.read<{ foldersMade?: boolean }>(`${API}/forms`)).foldersMade).toBe(true)
  })

  test('and its components, stylesheets and scripts', async () => {
    const { s, folder } = await site()
    folder('components/shared/parts/old')
    const { stylesheetsDir, scriptsDir } = s.h.server.config
    for (const dir of [stylesheetsDir, scriptsDir])
      mkdirSync(join(dir, 'themes', 'dark'), { recursive: true })
    const w = await s.opened()
    const folders = async (kind: string, workspace?: string) => {
      const out: string[] = []
      const walk = async (path: string) => {
        const { items } = await s.read<{ items: Entry[] }>(`${V1}/tree/${kind}/${path}`, workspace)
        for (const item of items.filter((one) => one.isFolder)) {
          out.push(`${item.path}${item.hasChildren ? '/' : ''}`)
          if (item.hasChildren) await walk(`children?parentPath=${encodeURIComponent(item.path)}`)
        }
      }
      await walk('root?take=100')
      return out.sort()
    }
    for (const [kind, has] of [
      ['partial-view', '/shared/parts/old'],
      ['stylesheet', '/themes/dark'],
      ['script', '/themes/dark'],
    ] as const) {
      const main = await folders(kind)
      expect(main).toContain(has)
      expect([kind, await folders(kind, w)]).toEqual([kind, main])
    }
  })

  test('History of a page made there offers its languages', async () => {
    const { s } = await site(LOCALISED)
    const type = await new ContentTypeRepository(s.db).byAlias('localised')
    const body = (en: string, fr: string) => ({
      template: null,
      values: [
        { alias: 'title', culture: 'en-US', segment: null, value: en },
        { alias: 'title', culture: 'fr-FR', segment: null, value: fr },
      ],
      variants: [
        { culture: 'en-US', segment: null, name: 'Home' },
        { culture: 'fr-FR', segment: null, name: 'Accueil' },
      ],
    })
    const w = await s.opened()
    const key = s.keyOf(
      await s.ok(
        'POST',
        '/document',
        { ...body('Hello', 'Bonjour'), documentType: { id: type?.key }, parent: null },
        w,
      ),
    )
    await s.ok('PUT', `/document/${key}`, body('Hello', 'Salut'), w)
    await s.ok('PUT', `/document/${key}`, body('Hi', 'Salut'), w)
    const history = async (query = '') =>
      s.read<{
        varies: boolean
        versions: Array<{ changes: Array<{ culture: string | null }> }>
      }>(`${API}/history/content/${key}/history${query}`, w)
    const all = await history()
    expect(all.varies).toBe(true)
    const english = await history('?show=en-US')
    expect(english.versions.length).toBeLessThan(all.versions.length)
    expect(english.versions.flatMap((v) => v.changes).filter((c) => c.culture === 'fr-FR')).toEqual(
      [],
    )
  })
})
