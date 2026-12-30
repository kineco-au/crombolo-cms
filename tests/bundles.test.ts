/**
 * Created packages: the definitions' CRUD, the two migration operations that
 * answer honestly, and the download — asserted by reading the zip back and
 * loading the bundle inside it through the importer that already exists, rather
 * than by inspecting bytes. docs/bundles.md.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { packageFileName } from '@crombolo/api-management'
import { type ContentTypeAggregate, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { readBundle, VERSION } from '@crombolo/server'
import { loadBundle, PLAIN_BUNDLE_FORMAT_VERSION } from '@crombolo/transfer'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { untar } from './support/tar.ts'

const open: Harness[] = []
const temporary: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (temporary.length > 0) rmSync(temporary.pop() as string, { recursive: true, force: true })
})

const PACKAGES = `${V1}/package`

/** Everything the contract requires, so a test names only what it cares about. */
const definition = (over: Record<string, unknown> = {}) => ({
  name: 'Starter kit',
  contentNodeId: null,
  contentLoadChildNodes: false,
  mediaIds: [],
  mediaLoadChildNodes: false,
  documentTypes: [],
  mediaTypes: [],
  dataTypes: [],
  components: [],
  partialViews: [],
  stylesheets: [],
  scripts: [],
  languages: [],
  dictionaryItems: [],
  ...over,
})

/** Umbraco's built-in Textstring, which every site has. */
const TEXTSTRING = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'

async function site() {
  const h = await signedInServer({ eachPublished: true })
  open.push(h)
  const create = async (over: Record<string, unknown> = {}) => {
    const response = await h.post(`${PACKAGES}/created`, definition(over))
    if (response.status !== 201)
      throw new Error(
        `Creating the package failed with ${response.status}: ${await response.text()}`,
      )
    return response.headers.get('umb-generated-resource') as string
  }
  /** A content type that may sit at the root, so content can be packaged. */
  const contentType = async (alias = 'packagedPage', name = 'Packaged Page') => {
    const response = await h.post(`${V1}/document-type`, {
      alias,
      name,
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
      properties: [
        {
          id: crypto.randomUUID(),
          container: null,
          alias: 'title',
          name: 'Title',
          description: null,
          dataType: { id: TEXTSTRING },
          variesByCulture: false,
          variesBySegment: false,
          sortOrder: 0,
          validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
          appearance: { labelOnTop: false },
        },
      ],
      containers: [],
      compositions: [],
      allowedDocumentTypes: [],
      allowedTemplates: [],
      defaultTemplate: null,
      parent: null,
    })
    if (response.status !== 201)
      throw new Error(
        `Creating the content type failed with ${response.status}: ${await response.text()}`,
      )
    return { id: response.headers.get('umb-generated-resource') as string, alias }
  }
  return { h, create, contentType }
}

/** The payload's files: everything in the package but its `package.json`. */
const payloadOf = (entries: Map<string, Uint8Array>): Map<string, Uint8Array> =>
  new Map([...entries].filter(([path]) => path !== 'package.json'))

/** The whole package, by path inside it. */
const downloadPackage = async (h: Harness, id: string): Promise<Map<string, Uint8Array>> => {
  const response = await h.call(`${PACKAGES}/created/${id}/download`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/gzip')
  return untar(new Uint8Array(await response.arrayBuffer()))
}

/** The payload a download carries, by path inside it. */
const download = async (h: Harness, id: string): Promise<Map<string, Uint8Array>> =>
  payloadOf(await downloadPackage(h, id))

const text = (entries: Map<string, Uint8Array>, path: string): string => {
  const bytes = entries.get(path)
  if (!bytes) throw new Error(`${path} is not in the archive: ${[...entries.keys()].join(', ')}`)
  return new TextDecoder().decode(bytes)
}

describe('the Packages section loads', () => {
  test('configuration names where the marketplace is', async () => {
    const { h } = await site()
    const config = await h.json<{ marketplaceUrl: string }>(`${PACKAGES}/configuration`)
    expect(config.marketplaceUrl).toContain('crombolo-extension')
  })

  test('migration status is an empty page, not a 501', async () => {
    const { h } = await site()
    const response = await h.call(`${PACKAGES}/migration-status`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ total: 0, items: [] })
  })

  test('migration status validates skip against take, as every page does', async () => {
    const { h } = await site()
    expect((await h.call(`${PACKAGES}/migration-status?skip=3&take=2`)).status).toBe(400)
  })

  test('running a package migration is a 404, because none can exist', async () => {
    const { h } = await site()
    const response = await h.call(`${PACKAGES}/Acme.Thing/run-migration`, { method: 'POST' })
    expect(response.status).toBe(404)
    const problem = (await response.json()) as { detail: string }
    expect(problem.detail).toContain('Package migrations do not exist')
  })

  test('the created list starts empty', async () => {
    const { h } = await site()
    expect(await h.json<unknown>(`${PACKAGES}/created`)).toEqual({ total: 0, items: [] })
  })
})

describe('created-package definitions', () => {
  test('round-trip through create, read, update and delete', async () => {
    const { h, create } = await site()
    const id = await create({ name: 'Blog' })

    const read = await h.json<{ id: string; name: string; packagePath: string }>(
      `${PACKAGES}/created/${id}`,
    )
    expect(read.id).toBe(id)
    expect(read.name).toBe('Blog')
    expect(read.packagePath).toBe('blog-1.0.0.tgz')

    expect(
      (
        await h.put(
          `${PACKAGES}/created/${id}`,
          definition({ name: 'Blog renamed', packagePath: 'blog.zip' }),
        )
      ).status,
    ).toBe(200)
    const renamed = await h.json<{ name: string }>(`${PACKAGES}/created/${id}`)
    expect(renamed.name).toBe('Blog renamed')

    expect((await h.del(`${PACKAGES}/created/${id}`)).status).toBe(200)
    expect((await h.call(`${PACKAGES}/created/${id}`)).status).toBe(404)
  })

  test('lists by name and pages', async () => {
    const { h, create } = await site()
    await create({ name: 'Zebra' })
    await create({ name: 'Apple' })
    const list = await h.json<{ total: number; items: { name: string }[] }>(`${PACKAGES}/created`)
    expect(list.total).toBe(2)
    expect(list.items.map((item) => item.name)).toEqual(['Apple', 'Zebra'])

    const page = await h.json<{ total: number; items: { name: string }[] }>(
      `${PACKAGES}/created?skip=1&take=1`,
    )
    expect(page.total).toBe(2)
    expect(page.items.map((item) => item.name)).toEqual(['Zebra'])
  })

  test('refuses a duplicate name and an empty one', async () => {
    const { h, create } = await site()
    await create({ name: 'Only one' })
    const duplicate = await h.post(`${PACKAGES}/created`, definition({ name: 'Only one' }))
    expect(duplicate.status).toBe(400)
    const problem = (await duplicate.json()) as { operationStatus: string }
    expect(problem.operationStatus).toBe('DuplicateName')
    expect((await h.post(`${PACKAGES}/created`, definition({ name: '  ' }))).status).toBe(400)
  })

  test('renaming onto another package is refused, renaming itself is not', async () => {
    const { h, create } = await site()
    await create({ name: 'First' })
    const second = await create({ name: 'Second' })
    expect(
      (await h.put(`${PACKAGES}/created/${second}`, definition({ name: 'First' }))).status,
    ).toBe(400)
    expect(
      (await h.put(`${PACKAGES}/created/${second}`, definition({ name: 'Second' }))).status,
    ).toBe(200)
  })

  test('a missing definition is a 404 on every operation that names one', async () => {
    const { h } = await site()
    const missing = '11111111-1111-1111-1111-111111111111'
    expect((await h.call(`${PACKAGES}/created/${missing}`)).status).toBe(404)
    expect((await h.put(`${PACKAGES}/created/${missing}`, definition())).status).toBe(404)
    expect((await h.del(`${PACKAGES}/created/${missing}`)).status).toBe(404)
    expect((await h.call(`${PACKAGES}/created/${missing}/download`)).status).toBe(404)
  })

  test('the client may choose the id, as the contract allows', async () => {
    const { h } = await site()
    const id = '22222222-2222-2222-2222-222222222222'
    const response = await h.post(`${PACKAGES}/created`, definition({ id, name: 'Chosen' }))
    expect(response.status).toBe(201)
    expect(response.headers.get('umb-generated-resource')).toBe(id)
    expect((await h.json<{ id: string }>(`${PACKAGES}/created/${id}`)).id).toBe(id)
  })
})

describe('the download', () => {
  /**
   * Even with nothing picked, the artifact knows what it is: a manifest naming
   * the package, so two downloads are not distinguishable only by filename.
   */
  test('an empty definition still downloads a manifest that names it', async () => {
    const { h, create } = await site()
    const id = await create({ name: 'Nothing picked' })
    const response = await h.call(`${PACKAGES}/created/${id}/download`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="nothing-picked-1.0.0.tgz"',
    )
    const packed = untar(new Uint8Array(await response.arrayBuffer()))
    expect([...packed.keys()]).toEqual(['package.json', 'bundle.json'])
    const entries = payloadOf(packed)
    const manifest = JSON.parse(text(entries, 'bundle.json')) as {
      label: string
      formatVersion: number
      integrity: string
    }
    expect(manifest.label).toBe('Nothing picked')
    expect(manifest.formatVersion).toBe(PLAIN_BUNDLE_FORMAT_VERSION)
    expect(manifest.integrity).toMatch(/^sha256-/)
  })

  test('a package carrying sections declares them and names itself', async () => {
    const { h, create } = await site()
    const entries = await download(h, await create({ name: 'Declared', languages: ['en-US'] }))
    const manifest = JSON.parse(text(entries, 'bundle.json')) as {
      label: string
      formatVersion: number
      carries: Record<string, string[]>
    }
    expect(manifest.label).toBe('Declared')
    expect(manifest.formatVersion).toBe(PLAIN_BUNDLE_FORMAT_VERSION)
    expect(manifest.carries.schema).toContain('schema/languages.ts')
  })

  test('carries the picked schema as the files schema/ would hold', async () => {
    const { h, create, contentType } = await site()
    const type = await contentType()

    const entries = await download(
      h,
      await create({ name: 'Schema only', documentTypes: [type.id] }),
    )
    expect([...entries.keys()]).toContain('schema/schema.ts')
    expect(text(entries, `components/content-types/${type.alias}.type.ts`)).toContain(
      `export const ${type.alias} = pageType(`,
    )
  })

  test('picks a content type by alias as well as by key', async () => {
    const { h, create, contentType } = await site()
    const type = await contentType('byAlias', 'By Alias')
    const entries = await download(
      h,
      await create({ name: 'By alias', documentTypes: [type.alias] }),
    )
    expect([...entries.keys()]).toContain('components/content-types/byAlias.type.ts')
  })

  test('leaves out a type that was not picked', async () => {
    const { h, create, contentType } = await site()
    const wanted = await contentType('wanted', 'Wanted')
    await contentType('unwanted', 'Unwanted')
    const entries = await download(
      h,
      await create({ name: 'One type', documentTypes: [wanted.id] }),
    )
    const files = [...entries.keys()].filter((path) => path.endsWith('.type.ts'))
    expect(files).toEqual(['components/content-types/wanted.type.ts'])
  })

  test('picks a data type by key and leaves the rest out', async () => {
    const { h, create } = await site()
    const made = await h.post(`${V1}/data-type`, {
      name: 'Big Text',
      editorAlias: 'Umbraco.TextArea',
      editorUiAlias: 'Umb.PropertyEditorUi.TextArea',
      values: [{ alias: 'maxChars', value: 500 }],
      parent: null,
    })
    expect(made.status).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string

    const entries = await download(h, await create({ name: 'One data type', dataTypes: [key] }))
    const files = [...entries.keys()].filter((path) => path.startsWith('components/data-types/'))
    expect(files).toHaveLength(1)
    expect(text(entries, files[0] as string)).toContain('Umbraco.TextArea')
    expect([...entries.keys()].filter((path) => path.startsWith('components/'))).toEqual(files)
  })

  /**
   * Built-ins are not written as schema files either (`schema-as-code.md`):
   * every site has them, so carrying one would ship a file the destination
   * already satisfies. Picking one is therefore allowed and carries nothing.
   */
  test('does not carry an unchanged built-in data type', async () => {
    const { h, create } = await site()
    const entries = await download(h, await create({ name: 'Built-in', dataTypes: [TEXTSTRING] }))
    expect([...entries.keys()].filter((path) => path.startsWith('components/data-types/'))).toEqual(
      [],
    )
  })

  test('carries a picked language', async () => {
    const { h, create } = await site()
    const entries = await download(h, await create({ name: 'Languages', languages: ['en-US'] }))
    expect(text(entries, 'schema/languages.ts')).toContain('en-US')
  })

  test('carries picked dictionary items as a .udt', async () => {
    const { h, create } = await site()
    const made = await h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    expect(made.status).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string

    const entries = await download(h, await create({ name: 'Words', dictionaryItems: [key] }))
    const udt = text(entries, 'dictionary.udt')
    expect(udt).toContain('Greeting')
    expect(udt).toContain('Hello')
  })

  test('carries a picked content subtree as a loadable bundle', async () => {
    const { h, create, contentType } = await site()
    const type = await contentType()

    const made = await h.post(`${V1}/document`, {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Packaged page' }],
    })
    if (made.status !== 201)
      throw new Error(`creating the document failed ${made.status}: ${await made.text()}`)
    const document = made.headers.get('umb-generated-resource') as string

    // The whole package: its package.json is inside the bundle's hash (story 306).
    const entries = await downloadPackage(
      h,
      await create({ name: 'With content', contentNodeId: document, contentLoadChildNodes: true }),
    )
    expect([...entries.keys()]).toContain('bundle.json')

    // Write the bundle out and load it the way an import would, so the package
    // is proved to carry a real bundle rather than a file of the right name.
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-package-'))
    temporary.push(dir)
    for (const [path, bytes] of entries) {
      // package.json too: the hash covers the package's identity (story 306).
      if (
        !path.startsWith('bundle.json') &&
        !path.startsWith('package.json') &&
        !path.startsWith('nodes/') &&
        !path.startsWith('media')
      )
        continue
      await mkdir(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), bytes)
    }
    const loaded = loadBundle(dir)
    expect(loaded.problems).toEqual([])
    expect(
      loaded.set?.nodes.some((node) => node.key.toLowerCase() === document.toLowerCase()),
    ).toBe(true)
  })

  test('downloads without media files unless asked, listing them either way (story 195)', async () => {
    const { h, create } = await site()
    const upload = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', upload)
    form.set('File', new File([new Uint8Array([1, 2, 3, 4])], 'photo.png'))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: upload, crops: [], focalPoint: null },
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Photo' }],
    })
    expect(made.status).toBe(201)
    const id = await create({
      name: 'With a photo',
      mediaIds: [made.headers.get('umb-generated-resource') as string],
    })
    const listed = (entries: Map<string, Uint8Array>) =>
      (JSON.parse(text(entries, 'media.json')) as { files: Array<{ uri?: string }> }).files

    // Umbraco's own Download button: the contract's route, with no choice.
    const without = await download(h, id)
    expect([...without.keys()].some((path) => path.startsWith('media/'))).toBe(false)
    expect(listed(without)).toHaveLength(1)
    expect(listed(without)[0]?.uri).toBeUndefined()

    // The Created view's own download, ticked.
    const response = await h.call(
      `${BACKOFFICE}/crombolo/api/bundles/created/${id}/download?withMedia=true`,
    )
    expect(response.status).toBe(200)
    const withMedia = payloadOf(untar(new Uint8Array(await response.arrayBuffer())))
    expect([...withMedia.keys()].some((path) => path.startsWith('media/'))).toBe(true)
    expect(listed(withMedia)[0]?.uri?.startsWith('bundle://')).toBe(true)
  })

  /**
   * The contract carries the two flags separately, so they have to be honoured
   * separately: picking a media item with its children must not drag a content
   * page's children in behind it.
   */
  test('honours contentLoadChildNodes and mediaLoadChildNodes independently', async () => {
    const { h, create, contentType } = await site()
    const type = await contentType()
    // A page under a page, which the type has to allow.
    const types = new ContentTypeRepository(h.server.db)
    const saved = (await types.byKey(type.id)) as ContentTypeAggregate
    await types.save({ ...saved, allowedContentTypes: [{ contentTypeKey: type.id, sortOrder: 0 }] })
    const page = async (name: string, parent: string | null) => {
      const made = await h.post(`${V1}/document`, {
        documentType: { id: type.id },
        template: null,
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      if (made.status !== 201)
        throw new Error(`creating ${name} failed ${made.status}: ${await made.text()}`)
      return made.headers.get('umb-generated-resource') as string
    }
    const parent = await page('Parent', null)
    const child = await page('Child', parent)

    const keys = async (id: string) => {
      const entries = await download(h, id)
      return [...entries.keys()]
        .filter((path) => path.startsWith('nodes/'))
        .map((path) =>
          path
            .slice('nodes/'.length)
            .replace(/\.json$/, '')
            .toLowerCase(),
        )
        .sort()
    }

    // Children off: the root alone.
    const without = await create({
      name: 'Without children',
      contentNodeId: parent,
      contentLoadChildNodes: false,
    })
    expect(await keys(without)).toEqual([parent.toLowerCase()])

    // Children on: both.
    const with_ = await create({
      name: 'With children',
      contentNodeId: parent,
      contentLoadChildNodes: true,
    })
    expect(await keys(with_)).toEqual([child.toLowerCase(), parent.toLowerCase()].sort())

    // Media asking for its children does not turn the content flag on.
    const mixed = await create({
      name: 'Mixed flags',
      contentNodeId: parent,
      contentLoadChildNodes: false,
      mediaIds: [],
      mediaLoadChildNodes: true,
    })
    expect(await keys(mixed)).toEqual([parent.toLowerCase()])
  })

  test('counts what the merged bundle actually holds', async () => {
    const { h, create, contentType } = await site()
    const type = await contentType()
    const made = await h.post(`${V1}/document`, {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Only page' }],
    })
    const document = made.headers.get('umb-generated-resource') as string
    const upload = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', upload)
    form.set('File', new File([new Uint8Array([1, 2, 3, 4])], 'photo.png'))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const photo = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: upload, crops: [], focalPoint: null },
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Photo' }],
    })
    expect(photo.status).toBe(201)
    const media = photo.headers.get('umb-generated-resource') as string

    // A page and a photo are exported apart, then merged into the one bundle.
    const entries = await download(
      h,
      await create({
        name: 'Counted',
        contentNodeId: document,
        contentLoadChildNodes: false,
        mediaIds: [media],
      }),
    )
    const manifest = JSON.parse(text(entries, 'bundle.json')) as {
      counts: Record<string, number>
      selector: { roots: string[]; asGiven: string[]; descendants: boolean }
      dependencies: { carried: string[]; schema: { contentTypes: Array<{ alias: string }> } }
    }
    expect(manifest.counts).toEqual({ document: 1, media: 1 })
    expect(manifest.selector.asGiven.map((k) => k.toLowerCase()).sort()).toEqual(
      [document, media].map((k) => k.toLowerCase()).sort(),
    )
    expect(manifest.selector.roots).toHaveLength(2)
    expect(manifest.selector.descendants).toBe(false)
    expect(manifest.dependencies.schema.contentTypes.map((t) => t.alias).sort()).toEqual(
      [type.alias, 'Image'].sort(),
    )
    expect(manifest.dependencies.carried).toHaveLength(2)
    expect((JSON.parse(text(entries, 'media.json')) as { files: unknown[] }).files).toHaveLength(1)
    const nodes = [...entries.keys()].filter((path) => path.startsWith('nodes/'))
    expect(nodes).toHaveLength(2)
  })

  test('is rebuilt on each download, so an edit after saving is carried', async () => {
    const { h, create } = await site()
    const id = await create({ name: 'Rebuilt', languages: ['en-US'] })
    const first = await download(h, id)
    expect(first.has('schema/languages.ts')).toBe(true)

    await h.put(`${PACKAGES}/created/${id}`, definition({ name: 'Rebuilt' }))
    const second = await download(h, id)
    expect(second.has('schema/languages.ts')).toBe(false)
  })
})

describe('the files half of a package', () => {
  /** Its own site: the file areas have to be writable directories under a temp root. */
  async function fileSite() {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-package-files-'))
    temporary.push(root)
    // A template is a page type's: the one a test makes draws this type.
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/homePage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const homePage = pageType({ name: 'Home Page', allowAtRoot: true })
`,
    })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        scriptsDir: join(root, 'scripts'),
      },
    })
    open.push(h)
    const create = async (over: Record<string, unknown> = {}) => {
      const response = await h.post(`${PACKAGES}/created`, definition(over))
      if (response.status !== 201)
        throw new Error(
          `Creating the package failed with ${response.status}: ${await response.text()}`,
        )
      return response.headers.get('umb-generated-resource') as string
    }
    return { h, create }
  }

  test('carries a picked stylesheet, script and partial view at their own paths', async () => {
    const { h, create } = await fileSite()
    const made = async (route: string, name: string, content: string) => {
      const response = await h.post(`${V1}/${route}`, { name, parent: null, content })
      expect(response.status).toBe(201)
      return decodeURIComponent(response.headers.get('umb-generated-resource') as string)
    }
    const stylesheet = await made('stylesheet', 'site.css', 'body { margin: 0 }')
    const script = await made('script', 'site.js', 'console.log(1)')
    const partial = await made('partial-view', 'nav.cshtml', 'export default () => <nav />')

    const entries = await download(
      h,
      await create({
        name: 'Files',
        stylesheets: [stylesheet],
        scripts: [script],
        partialViews: [partial],
      }),
    )
    expect(text(entries, 'styles/site.css')).toBe('body { margin: 0 }')
    expect(text(entries, 'scripts/site.js')).toBe('console.log(1)')
    // A component picked either way is the extension's code (story 312).
    // Made at the tree's root, so in components/shared/ (story 538).
    expect(text(entries, 'src/server/components/shared/nav.tsx')).toBe(
      'export default () => <nav />',
    )
    expect(entries.has('components/shared/nav.tsx')).toBe(false)
  })

  test('keeps a file inside a folder at its folder path', async () => {
    const { h, create } = await fileSite()
    expect((await h.post(`${V1}/stylesheet/folder`, { name: 'shared', parent: null })).status).toBe(
      201,
    )
    const created = await h.post(`${V1}/stylesheet`, {
      name: 'theme.css',
      parent: { path: '/shared' },
      content: 'a { color: red }',
    })
    const path = decodeURIComponent(created.headers.get('umb-generated-resource') as string)

    const entries = await download(h, await create({ name: 'Nested', stylesheets: [path] }))
    expect(text(entries, 'styles/shared/theme.css')).toBe('a { color: red }')
  })

  test('carries a picked template as its view', async () => {
    const { h, create } = await fileSite()
    const made = await h.post(`${V1}/template`, {
      name: 'Home Page',
      alias: 'homePage',
      content: 'export default () => <h1>Home</h1>',
    })
    expect(made.status).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string

    const id = await create({ name: 'Templates', templates: [key] })
    const entries = await downloadPackage(h, id)
    // An extension's components are its code, declared by its factory (story 312).
    expect(text(entries, 'src/server/components/content-types/homePage.tsx')).toContain(
      '<h1>Home</h1>',
    )
    expect(text(entries, 'src/server/index.ts')).toContain(`"homePage": c0`)
    expect(JSON.parse(text(entries, 'package.json'))).toMatchObject({
      exports: { '.': './src/server/index.ts' },
      crombolo: {
        bundleType: 'extension',
        server: 'extension',
        schemaVersion: 6,
        permissions: { templates: expect.any(String) },
      },
    })
    expect(JSON.parse(text(entries, 'bundle.json')).carries?.components).toBeUndefined()

    // A site bundle carries it as the other site's own (story 312).
    const kind = await h.put(`${BACKOFFICE}/crombolo/api/bundles/created/${id}/package`, {
      kind: 'site',
    })
    expect(kind.status).toBe(200)
    const site = await downloadPackage(h, id)
    expect(text(site, 'components/content-types/homePage.tsx')).toContain('<h1>Home</h1>')
    expect(site.has('src/server/index.ts')).toBe(false)
    expect(JSON.parse(text(site, 'package.json'))).toMatchObject({
      private: true,
      crombolo: { bundleType: 'site' },
    })
  })

  test('a file that has since been deleted is dropped, not an error', async () => {
    const { h, create } = await fileSite()
    const id = await create({ name: 'Gone', stylesheets: ['/never-existed.css'] })
    const entries = await download(h, id)
    expect([...entries.keys()].filter((path) => path.startsWith('styles/'))).toEqual([])
  })
})

describe('packageFileName', () => {
  test('names a tarball as npm pack does, scope folded in', () => {
    expect(packageFileName('Starter Kit')).toBe('starter-kit-1.0.0.tgz')
    expect(packageFileName('  Blog/2024  ', '2.1.0')).toBe('blog-2024-2.1.0.tgz')
    expect(packageFileName('@acme/tasks', '1.2.3')).toBe('acme-tasks-1.2.3.tgz')
    expect(packageFileName('***')).toBe('package-1.0.0.tgz')
  })
})

describe('the download is an npm package', () => {
  const PACKAGE_API = `${BACKOFFICE}/crombolo/api/bundles/created`

  test('its package.json names it, keys it for the marketplace, and declares the core', async () => {
    const { h, create } = await site()
    const json = JSON.parse(
      text(await downloadPackage(h, await create({ name: 'Starter Kit' })), 'package.json'),
    )
    expect(json).toEqual({
      name: 'starter-kit',
      version: '1.0.0',
      keywords: ['crombolo-extension'],
      files: ['bundle.json'],
      peerDependencies: { '@crombolo/crombolo': `>=${VERSION}` },
      crombolo: { id: 'starter-kit', name: 'Starter Kit', bundleType: 'extension', content: true },
    })
  })

  test('unpacked, it is a bundle the installer accepts', async () => {
    const { h, create } = await site()
    const entries = await downloadPackage(h, await create({ name: 'Installable' }))
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-package-'))
    temporary.push(dir)
    for (const [path, bytes] of entries) {
      await mkdir(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), bytes)
    }
    const resolved = readBundle(dir, dir)
    expect(resolved.package.packageName).toBe('installable')
    expect(resolved.set.manifest.label).toBe('Installable')
  })

  test('takes the npm name and version set on the definition, and refuses one npm would not', async () => {
    const { h, create } = await site()
    const id = await create({ name: 'Named' })
    const route = `${PACKAGE_API}/${id}/package`
    expect(await h.json<Record<string, unknown>>(route)).toEqual({
      name: 'named',
      version: '1.0.0',
      kind: 'extension',
      set: { name: false, version: false },
    })

    const refused = await h.call(route, {
      method: 'PUT',
      body: JSON.stringify({ name: 'Not A Name', version: '1' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(refused.status).toBe(400)

    const saved = await h.call(route, {
      method: 'PUT',
      body: JSON.stringify({ name: '@acme/named', version: '2.3.0' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(saved.status).toBe(200)
    const response = await h.call(`${PACKAGES}/created/${id}/download`)
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="acme-named-2.3.0.tgz"',
    )
    const json = JSON.parse(
      text(untar(new Uint8Array(await response.arrayBuffer())), 'package.json'),
    )
    expect([json.name, json.version, json.crombolo.id]).toEqual(['@acme/named', '2.3.0', 'named'])

    // An empty value goes back to the default.
    await h.call(route, {
      method: 'PUT',
      body: JSON.stringify({ name: '', version: '' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(await h.json<Record<string, unknown>>(route)).toMatchObject({
      name: 'named',
      version: '1.0.0',
    })
  })
})
