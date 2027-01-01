/** Story 1110: an export into a folder that has content files leaves one for each item there is. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { importStager } from '@crombolo/cli'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, NodeRepository, type NodeRow } from '@crombolo/data'
import { definitionPlaces, loadSchemaDirectory } from '@crombolo/schema'
import {
  compileSeed,
  exportSeed,
  installBundleContent,
  MediaFileStore,
  mediaStoreFor,
  type SeedExportOptions,
} from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { picture } from './support/media-languages.ts'
import { closeSites, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(90_000)
closeSites()

type Kind = 'document' | 'media' | 'element'
const AT = { document: 'document', media: 'media', element: 'element/folder' } as const
const DIR = { document: 'pages', media: 'media', element: 'library' } as const

/** In each tree: Harbour, with Boats in it and Oars in that, and News beside it. */
async function site() {
  const s = await workspaceSite({}, { onDisk: true })
  const { h } = s
  const { config, db } = h.server
  const root = config.siteDir
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await s.send(h, method, path, body)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  const image = (await new ContentTypeRepository(db, { kind: 'media' }).byAlias('Image'))
    ?.key as string
  const keys = await inMain(h, async (main) => {
    const made = async (path: string, body: unknown, at: Harness = main) => {
      const answer = await at.post(`${V1}/${path}`, body)
      expect(answer.status, await answer.clone().text()).toBe(201)
      return answer.headers.get('umb-generated-resource') as string
    }
    const text = (value: string) => ({
      values: [{ alias: 'body', culture: null, segment: null, value }],
    })
    const uploaded = async (name: string, parent: string, bytes: Uint8Array) => {
      const id = crypto.randomUUID()
      const form = new FormData()
      form.set('Id', id)
      form.set('File', new File([bytes as BlobPart], name))
      expect((await main.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(
        201,
      )
      return made('media', {
        ...s.body('media', name, parent),
        mediaType: { id: image },
        values: [
          { alias: 'umbracoFile', culture: null, segment: null, value: { temporaryFileId: id } },
        ],
      })
    }
    const tree = async (kind: Kind) => {
      const holder = (name: string, parent: string | null) =>
        kind === 'element'
          ? made('element/folder', { name, parent: parent ? { id: parent } : null }, h)
          : made(kind, {
              ...s.body(kind, name, parent),
              ...(kind === 'document' ? text(name) : {}),
            })
      const top = await holder('Harbour', null)
      const within = await holder('Boats', top)
      const news = await holder('News', null)
      const leaf =
        kind === 'media'
          ? await uploaded('Oars.png', within, picture(6, 4))
          : await made(kind, { ...s.body(kind, 'Oars', within), ...text('Oars') })
      return { top, within, news, leaf }
    }
    return {
      document: await tree('document'),
      media: await tree('media'),
      element: await tree('element'),
    }
  })
  const nodes = new NodeRepository(db)
  const files = new MediaFileStore(await mediaStoreFor(config))
  const everyPage = async () => (await nodes.children(-1, ObjectTypes.Document, 0, 100)).items
  const exported = async (to = root, options: Partial<SeedExportOptions> = {}) =>
    exportSeed(db, to, {
      pages: await everyPage(),
      library: true,
      media: true,
      everyPage: true,
      files,
      typescript: definitionPlaces(
        loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir }),
        { schemaDir: config.schemaDir, componentsDir: config.componentsDir },
      ),
      ...options,
    })
  const listed = (at = root) =>
    readdirSync(join(at, 'content'), { recursive: true, encoding: 'utf8' }).sort()
  /** What the same export leaves in a folder that had nothing. */
  const fresh = async () => {
    const to = mkdtempSync(join(root, 'fresh-'))
    await exported(to)
    const out = listed(to)
    rmSync(to, { recursive: true, force: true })
    return out
  }
  const applied = async () => {
    const build = await compileSeed(db, config)
    expect(build.findings).toEqual([])
    const bundle = mkdtempSync(join(root, 'bundle-'))
    writeSeedPackage(build, bundle)
    const stager = importStager(config, { server: h.server, publishes: true })
    const result = await installBundleContent(db, config, {
      bundle,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
      stage: stager.stage,
    }).finally(() => stager.close())
    expect([result.problems, result.check.outstanding.map((f) => f.message)]).toEqual([[], []])
    return result.check.counts
  }
  const node = async (key: string) => (await nodes.byKey(key)) as NodeRow
  const has = (path: string) => existsSync(join(root, 'content', path))
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, 'content', path)), { recursive: true })
    writeFileSync(join(root, 'content', path), text)
  }
  return { ...s, ok, root, keys, node, exported, listed, fresh, applied, has, put, everyPage }
}
type Site = Awaited<ReturnType<typeof site>>

const NOTHING = { create: 0, update: 0, move: 0 }

/** The export again: what is there is what a new folder is given, and applying it changes nothing. */
async function oneEach(s: Site) {
  const result = await s.exported()
  expect(s.listed()).toEqual(await s.fresh())
  const counts: Record<string, number> = { ...(await s.applied()) }
  for (const [name, none] of Object.entries(NOTHING)) expect(counts[name] ?? 0, name).toBe(none)
  return result
}

const bin = (s: Site, kind: Kind, key: string) =>
  s.ok('PUT', `${V1}/${AT[kind]}/${key}/move-to-recycle-bin`, {})
const renamed = async (s: Site, kind: Kind, key: string, name: string) => {
  if (kind === 'element') return s.ok('PUT', `${V1}/element/folder/${key}`, { name })
  const { mediaType, documentType, parent, ...body } = s.body(kind, name, null) as Record<
    string,
    unknown
  >
  await s.ok('PUT', `${V1}/${kind}/${key}`, body)
  if (kind === 'document')
    await s.ok('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [] })
}

describe(`an export over content files (story 1110, ${dialectUnderTest})`, () => {
  for (const kind of ['document', 'media', 'element'] as const) {
    const leaf = kind === 'media' ? 'oars.png.ts' : 'oars.ts'
    const was = `content/${DIR[kind]}/${kind === 'media' ? 'Harbour/Boats/oars.png' : 'harbour/boats/oars.ts'}`

    test(`a ${kind} moved, then renamed, leaves one file for it and each below it`, async () => {
      const s = await site()
      const { within, news } = s.keys[kind]
      await oneEach(s)
      await s.ok('PUT', `${V1}/${AT[kind]}/${within}/move`, { target: { id: news } })
      const { removed, left } = await oneEach(s)
      expect(removed).toContain(was)
      expect(left).toEqual([])
      const own = s.listed().filter((path) => path.startsWith(DIR[kind]) && path.endsWith(leaf))
      expect(own).toHaveLength(1)
      await renamed(s, kind, within, 'Ships')
      expect((await oneEach(s)).left).toEqual([])
      expect((await oneEach(s)).removed).toEqual([])
    })

    test(`a ${kind} in the recycle bin leaves none, nor once it is deleted from there`, async () => {
      const s = await site()
      const { within, leaf: item, top } = s.keys[kind]
      await s.exported()
      await bin(s, kind, within)
      expect((await oneEach(s)).removed).toContain(was)

      await s.ok('PUT', `${V1}/recycle-bin/${AT[kind]}/${within}/restore`, { target: { id: top } })
      await oneEach(s)
      expect(s.has(was.slice('content/'.length))).toBe(true)
      await bin(s, kind, within)
      await s.ok('DELETE', `${V1}/recycle-bin/${AT[kind]}/${within}`)
      expect(await s.node(item)).toBeUndefined()
      const { removed, left } = await oneEach(s)
      expect(removed).toContain(was)
      expect(left).toEqual([])
    })
  }

  test('a file that names nothing here, or that can’t be read, stays and is named', async () => {
    const s = await site()
    await s.exported()
    const own = "import { page } from '@crombolo/crombolo/content'\n"
    s.put('pages/harbour/mine.ts', `${own}\nexport default page(nothing, {})\n`)
    s.put('pages/harbour/boats/notes.md', 'Mine\n')
    s.put('media/Harbour/plan.txt', 'Mine\n')
    s.put('library/broken.ts', 'export default {')
    await s.ok('PUT', `${V1}/document/${s.keys.document.within}/move`, {
      target: { id: s.keys.document.news },
    })
    const { removed, left } = await s.exported()
    expect(removed.sort()).toEqual([
      'content/pages/harbour/boats.ts',
      'content/pages/harbour/boats/oars.ts',
    ])
    expect(left.map(({ file }) => file).sort()).toEqual([
      'content/library/broken.ts',
      'content/media/Harbour/plan.txt',
      'content/pages/harbour/boats/notes.md',
      'content/pages/harbour/mine.ts',
    ])
    for (const { file } of left) expect(existsSync(join(s.root, file)), file).toBe(true)
  })

  test('an export of one page looks in its own folder alone, and names another file of a page it wrote', async () => {
    const s = await site()
    const { top, within, news, leaf } = s.keys.document
    await s.exported()
    const before = s.listed()
    await s.ok('PUT', `${V1}/document/${leaf}/move`, { target: { id: top } })
    await bin(s, 'document', news)
    const part = { library: false, media: false, everyPage: false }

    const one = await s.exported(s.root, { ...part, pages: [await s.node(top)] })
    expect(one.removed).toEqual(['content/pages/harbour/boats/oars.ts'])
    expect(one.left).toEqual([])
    expect(s.has('pages/news.ts')).toBe(true)
    expect(s.listed().filter((path) => !path.startsWith('pages'))).toEqual(
      before.filter((path) => !path.startsWith('pages')),
    )

    const other = await s.exported(s.root, { ...part, pages: [await s.node(within)] })
    expect(other.removed).toEqual([])
    expect(other.left.map(({ file }) => file)).toEqual(['content/pages/harbour/boats.ts'])
    expect(s.has('pages/harbour/boats.ts')).toBe(true)
  })

  test('what whoever asks may not open keeps its file', async () => {
    const s = await site()
    const { within, news } = s.keys.document
    await s.exported()
    await s.ok('PUT', `${V1}/document/${within}/move`, { target: { id: news } })
    const result = await s.exported(s.root, { opens: async (page) => page.key !== news })
    expect([result.removed, result.withheld]).toEqual([[], 1])
    expect(s.has('pages/news.ts')).toBe(true)
    expect(s.has('pages/harbour/boats/oars.ts')).toBe(true)
  })

  test('a media item whose file can’t be read keeps what it has', async () => {
    const s = await site()
    const { leaf, news } = s.keys.media
    await s.exported()
    await s.ok('PUT', `${V1}/media/${leaf}/move`, { target: { id: news } })
    const files = new MediaFileStore(await mediaStoreFor(s.h.server.config))
    files.open = async () => undefined
    const { removed, left } = await s.exported(s.root, { files })
    expect(removed).toEqual([])
    expect(left.map(({ file }) => file).sort()).toEqual([
      'content/media/Harbour/Boats/oars.png',
      'content/media/Harbour/Boats/oars.png.ts',
    ])
    expect(s.has('media/Harbour/Boats/oars.png')).toBe(true)
    expect(s.has('media/News/oars.png.ts')).toBe(false)
  })

  test('a name that changes in its letters’ case alone keeps its file, under the new name', async () => {
    const s = await site()
    await s.exported()
    await renamed(s, 'media', s.keys.media.top, 'HARBOUR')
    await oneEach(s)
    expect(s.listed()).toContain('media/HARBOUR/Boats/oars.png')
    expect(s.listed().filter((path) => path.startsWith('media/Harbour'))).toEqual([])
  })

  test('a page whose parent’s file is missing has no second one', async () => {
    const s = await site()
    await s.exported()
    rmSync(join(s.root, 'content/pages/harbour.ts'))
    await s.ok('PUT', `${V1}/document/${s.keys.document.within}/move`, {
      target: { id: s.keys.document.news },
    })
    expect((await oneEach(s)).left).toEqual([])
  })

  test('a file put elsewhere by hand goes, as its page is where the site has it', async () => {
    const s = await site()
    await s.exported()
    const at = (path: string) => join(s.root, 'content/pages', path)
    const text = readFileSync(at('news.ts'), 'utf8')
    const key = s.keys.document.news
    writeFileSync(at('news.ts'), text.includes(key) ? text : text.replace('{', `{ key: '${key}',`))
    renameSync(at('news.ts'), at('old.ts'))
    expect((await oneEach(s)).removed).toEqual(['content/pages/old.ts'])
  })
})

describe('content export', () => {
  test.skipIf(dialectUnderTest !== 'sqlite')(
    'says what it took away and what it left, in words and in -o json',
    async () => {
      const s = await site()
      const { config } = s.h.server
      const run = (...args: string[]) => {
        const ran = command(args, {
          cwd: s.root,
          env: {
            ...process.env,
            CROMBOLO_SQLITE_FILE: config.sqliteFile,
            CROMBOLO_SCHEMA_DIR: config.schemaDir,
            CROMBOLO_COMPONENTS_DIR: config.componentsDir,
            CROMBOLO_MEDIA_DIR: config.mediaDir,
            CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
          },
        })
        expect(ran.code, `${args.join(' ')}\n${ran.out}${ran.err}`).toBe(0)
        return ran
      }
      run('content', 'export', '--all')
      s.put('pages/notes.md', 'Mine\n')
      const { within, news, top } = s.keys.document
      await s.ok('PUT', `${V1}/document/${within}/move`, { target: { id: news } })
      const { out, err } = run('content', 'export', '--all')
      const said = `${out}${err}`
      expect(said).toContain('removed  content/pages/harbour/boats.ts')
      expect(said).toContain('left     content/pages/notes.md')
      await s.ok('PUT', `${V1}/document/${within}/move`, { target: { id: top } })
      expect(JSON.parse(run('content', 'export', '--all', '-o', 'json').out)).toMatchObject({
        removed: expect.arrayContaining(['content/pages/news/boats.ts']),
        left: [{ file: 'content/pages/notes.md', why: expect.any(String) }],
      })
    },
  )
})
