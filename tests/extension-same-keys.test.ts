/**
 * Story 459, decision 18: an extension's items are the same on every site, by their keys.
 * Two sites installing it hold its root page, its pages and its types under the same keys;
 * a locked site (story 388) makes its own install's, upgrade's and remove's changes there;
 * and the same install, upgrade or remove, made where the content is made and staged on the
 * locked site, is held there, while an edit to one of its pages applies.
 *
 * Two sites cannot share one Postgres schema in a test, so each runs in turn: the site where
 * content is made first, its changes taken as bytes, then the locked one.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  ExtensionItemRepository,
  NodeRepository,
} from '@crombolo/data'
import {
  type BundleActor,
  extensionRootKey,
  localBundleAdmin,
  type PackageInstaller,
  REMOTE_API_PATH,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type ContentSet,
  exportBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { packDirectory } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { productType, shopTypes } from './support/extension-types.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

/** Story 543: the site content is made on has the extension, at the version installed. */
const CONTENT_SITE_HAS_IT = {
  install: async () => ({ ok: true as const }),
  uninstall: async () => ({ ok: true as const }),
}

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`
const PRODUCT_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const product = pageType({
  name: 'Product',
  allowAtRoot: true,
  get allowChildren() {
    return [product]
  },
  properties: { blurb: { type: textstring, name: 'Blurb' } },
})
`
const schemaOf = (product: string): BundleFile[] => shopTypes(product)
const PRODUCT = productType()
const PRODUCT_V2 = productType('price')

const HOME = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4d01'
const CATALOGUE = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4d02'
const WIDGET = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4d03'
const ROOT = extensionRootKey('@acme/shop')
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const ACTOR: BundleActor = { id: null, name: 'test', email: null, isAdmin: true, source: 'cli' }

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const temp = (prefix: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${prefix}-`))
  dirs.push(dir)
  return dir
}

const documents = async (db: Db) => {
  const state = await currentSchemaState(db)
  return new DocumentRepository(db, {
    nodeState: { version: state.version, revision: state.revision },
  })
}

const draft = (key: string, type: string, parent: string | null, name: string, blurb?: string) => ({
  key,
  contentTypeKey: type,
  componentKey: null,
  parentKey: parent,
  values: blurb ? [{ alias: 'blurb', culture: null, segment: null, value: blurb }] : [],
  variants: [{ culture: null, segment: null, name }],
})

/** The pages the package ships: Catalogue with Widget under it, exported from a source. */
let payload: BundleFile[] = []
/** The next version's: its own export, with Widget's blurb changed. */
let payloadV2: BundleFile[] = []
beforeAll(async () => {
  const root = temp('same-keys-source')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/product.type.ts': PRODUCT_TYPE,
  })
  const source = await signedInServer({
    config: {
      siteDir: root,
      sqliteFile: join(root, 'source.sqlite'),
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
    },
  })
  const db = source.server.db
  const type = (await new ContentTypeRepository(db).byAlias('product'))?.key as string
  const repo = await documents(db)
  await repo.createAndPublish(draft(CATALOGUE, type, null, 'Catalogue', 'All of it'), null)
  await repo.createAndPublish(draft(WIDGET, type, CATALOGUE, 'Widget', 'A widget'), null)
  const node = await new NodeRepository(db).byKey(CATALOGUE)
  const { set } = await exportBundle(db, {
    roots: node ? [node] : [],
    asGiven: [CATALOGUE],
    descendants: true,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  })
  await source.db.close()
  const pagesOf = (content: ContentSet) =>
    writeBundle(content, undefined, schemaOf(PRODUCT)).filter(
      (file) => !/^(schema|components)\//.test(file.path),
    )
  payload = pagesOf(set as ContentSet)
  const v1 = set as ContentSet
  payloadV2 = pagesOf({
    ...v1,
    manifest: { ...v1.manifest, id: crypto.randomUUID() },
    nodes: v1.nodes.map((node) =>
      node.key === WIDGET
        ? {
            ...node,
            values: node.values.map((v) =>
              v.property === 'blurb' ? { ...v, value: 'A widget, version 2' } : v,
            ),
          }
        : node,
    ),
  })
}, 120_000)

/** The package at a version, packed: its pages, and its schema at that version. */
function packed(
  version: string,
  pages: BundleFile[],
  product: string,
): { dir: string; file: string } {
  const dir = temp(`same-keys-package-${version}`)
  const files = writeBundlePackage([...pages, ...schemaOf(product)], {
    name: '@acme/shop',
    version,
    id: 'acme-shop',
    label: 'Shop',
    peerRange: `^${VERSION}`,
    bundleType: 'extension',
    root: { path: '/shop', type: 'shopRoot' },
  })
  for (const file of files) {
    const target = join(dir, file.path)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, file.bytes ?? (file.text as string))
  }
  const file = join(temp('same-keys-download'), `acme-shop-${version}.tgz`)
  writeFileSync(file, packDirectory(dir))
  return { dir, file }
}
const V1_PACKAGE = () => packed('1.0.0', payload, PRODUCT)
const V2_PACKAGE = () => packed('2.0.0', payloadV2, PRODUCT_V2)

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** One copy of the site, holding Home; locked, it takes its content only by a change. */
async function site(options: { locked?: boolean } = {}) {
  const root = temp('same-keys-site')
  writeFiles(root, {
    'package.json': JSON.stringify({ name: 'a-site', dependencies: {} }),
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      ...(options.locked ? { contentEditing: 'locked' as const } : {}),
      ...(dialectUnderTest === 'postgres' ? { pgDump: 'true' } : {}),
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  // An extension's types are files under components/, which a change carries as code (story 509).
  await giveAdminsInstallCode(h)
  const db = h.server.db
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  await (await documents(db)).createAndPublish(draft(HOME, type, null, 'Home'), null)
  const packages = new Map<string, string>()
  const installer: PackageInstaller = async (action, specifier, where) => {
    const json = JSON.parse(await Bun.file(join(where, 'package.json')).text())
    json.dependencies ??= {}
    for (const [name, dir] of packages) {
      const target = join(where, 'node_modules', name)
      if (action === 'add') {
        if (!existsSync(dir)) continue
        rmSync(target, { recursive: true, force: true })
        mkdirSync(join(target, '..'), { recursive: true })
        cpSync(dir, target, { recursive: true })
        json.dependencies[name] = specifier
      } else if (specifier === name) {
        rmSync(target, { recursive: true, force: true })
        delete json.dependencies[name]
      }
    }
    writeFileSync(join(where, 'package.json'), JSON.stringify(json))
    return { ok: true, output: '' }
  }
  const admin = await localBundleAdmin(db, h.server.config, {
    install: installer,
    extensionLock: CONTENT_SITE_HAS_IT,
  })
  const install = async (pkg: { dir: string; file: string }) => {
    packages.clear()
    packages.set('@acme/shop', pkg.dir)
    const outcome = await admin.install(ACTOR, { name: pkg.file, file: true, grant: [] })
    expect(outcome.ok, outcome.message).toBe(true)
    expect(outcome.content?.applied, outcome.content?.message).toBe(true)
  }
  const remove = async () => {
    const removed = await admin.uninstall(ACTOR, '@acme/shop')
    expect(removed.ok, removed.message).toBe(true)
  }
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const changes = async () =>
    (
      (await (await remote('changes')).json()) as {
        items: Array<{ id: string; key: string; kind: string; name: string | null }>
      }
    ).items
  /** The newest change, as bytes. */
  const newest = async () => {
    const made = (await changes())[0] as { id: string; key: string }
    const response = await remote(`changes/${made.id}/bundle`)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      key: made.key,
      bundle: {
        bytes: new Uint8Array(await response.arrayBuffer()),
        sha: response.headers.get('crombolo-sha256') as string,
      } as Bytes,
    }
  }
  /** A change staged here, then its workspace merged: the staging's status and conflicts. */
  const stageAndMerge = async (bundle: Bytes) => {
    const staged = await remote('changes?stage=true', {
      method: 'PUT',
      body: bundle.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': bundle.sha, 'content-type': 'application/gzip' },
    })
    const body = (await staged.json()) as {
      workspace: string | null
      skipped?: string[]
      conflicts?: Array<{ says: string }>
    }
    const says = (body.conflicts ?? []).map((c) => c.says)
    if (staged.status === 200 && body.workspace) {
      const merged = await send('POST', `${WORKSPACES}/${body.workspace}/publish`, { accept: [] })
      expect(merged.status, await merged.clone().text()).toBe(200)
    }
    return { status: staged.status, says, skipped: body.skipped ?? [] }
  }
  /** Saves Widget's blurb in a workspace and merges it, as an editor does. */
  const editInWorkspace = async (value: string) => {
    const opened = await send('POST', WORKSPACES, { name: 'Shop copy' })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const workspace = ((await opened.json()) as { key: string }).key
    const at = { 'crombolo-workspace': workspace }
    const read = (await (await send('GET', `${V1}/document/${WIDGET}`, undefined, at)).json()) as {
      variants: { name: string }[]
    }
    const saved = await send(
      'PUT',
      `${V1}/document/${WIDGET}`,
      {
        template: null,
        values: [{ alias: 'blurb', culture: null, segment: null, value }],
        variants: read.variants.map((v) => ({ culture: null, segment: null, name: v.name })),
      },
      at,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    const merged = await send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
  }
  /** What the extension owns here, by kind and key. */
  const keys = async () =>
    (await new ExtensionItemRepository(db).of('acme-shop'))
      .map((item) => `${item.kind} ${item.key}`)
      .sort()
  /** Each of its pages: where it is, whether it is binned, its blurb. */
  const pages = async () => {
    const nodes = new NodeRepository(db)
    const repo = await documents(db)
    const out: Record<string, unknown> = {}
    for (const key of [ROOT, CATALOGUE, WIDGET]) {
      const node = await nodes.byKey(key)
      const parent = node ? (await nodes.byIds([node.parentId]))[0]?.key : undefined
      out[key] = node
        ? {
            parent,
            trashed: node.trashed,
            blurb: (await repo.byKey(key))?.values.find((v) => v.alias === 'blurb')?.value ?? null,
          }
        : null
    }
    return out
  }
  /** How many pages are called "shop" under Home: one root, never a second. */
  const shops = async () =>
    (
      await new NodeRepository(db).childrenNamed(
        (await new NodeRepository(db).byKey(HOME))?.id ?? -1,
        [ObjectTypes.Document],
        'shop',
      )
    ).length
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return {
    h,
    db,
    install,
    remove,
    changes,
    newest,
    stageAndMerge,
    editInWorkspace,
    keys,
    pages,
    shops,
    close,
  }
}

describe(`an extension's items on two sites (${dialectUnderTest}, story 459)`, () => {
  test('hold the same keys, and its install made where content is made is held on a locked site', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const keysThere = await a.keys()
    const pagesThere = await a.pages()
    const installed = await a.newest()
    await a.close()

    const b = await site({ locked: true })
    await b.install(V1_PACKAGE())
    expect(await b.keys()).toEqual(keysThere)
    expect(keysThere).toContain(`root ${ROOT}`)
    expect(keysThere).toContain(`page ${CATALOGUE}`)
    expect(keysThere.filter((key) => key.startsWith('content-type')).length).toBe(2)
    expect(await b.pages()).toEqual(pagesThere)
    const staged = await b.stageAndMerge(installed.bundle)
    expect([staged.status, staged.says]).toEqual([200, []])
    expect(await b.pages()).toEqual(pagesThere)
    expect(await b.shops()).toBe(1)
  }, 180_000)

  test('an edit made there to a page it ships applies on the locked site', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    await a.editInWorkspace('Edited there')
    const edited = await a.newest()
    await a.close()

    const b = await site({ locked: true })
    await b.install(V1_PACKAGE())
    expect((await b.stageAndMerge(installed.bundle)).status).toBe(200)
    const staged = await b.stageAndMerge(edited.bundle)
    expect([staged.status, staged.says]).toEqual([200, []])
    expect((await b.pages())[WIDGET]).toMatchObject({ blurb: 'Edited there', trashed: false })
  }, 180_000)

  test('its upgrade made there is held on a locked site that upgraded too', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    await a.install(V2_PACKAGE())
    const upgraded = await a.newest()
    const keysThere = await a.keys()
    const pagesThere = await a.pages()
    await a.close()

    expect(upgraded.key).not.toBe(installed.key)
    expect(pagesThere[WIDGET]).toMatchObject({ blurb: 'A widget, version 2' })

    // Each change in turn, as each site made the same step.
    const b = await site({ locked: true })
    await b.install(V1_PACKAGE())
    const first = await b.stageAndMerge(installed.bundle)
    expect([first.status, first.says]).toEqual([200, []])
    await b.install(V2_PACKAGE())
    expect(await b.keys()).toEqual(keysThere)
    const second = await b.stageAndMerge(upgraded.bundle)
    expect([second.status, second.says]).toEqual([200, []])
    expect(await b.pages()).toEqual(pagesThere)
    expect(await b.shops()).toBe(1)
    const product = await new ContentTypeRepository(b.db).byAlias('product')
    expect((product?.properties ?? []).map((p) => p.alias)).toContain('price')
  }, 180_000)

  test('its remove is no change to carry: each site removes it, and both hold the same', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const before = (await a.changes()).length
    await a.remove()
    // The root goes to the bin by the remove itself, recorded as no change.
    expect((await a.changes()).length).toBe(before)
    const there = await a.pages()
    await a.close()

    const b = await site({ locked: true })
    await b.install(V1_PACKAGE())
    await b.remove()
    const here = await b.pages()
    // In the bin on both, each page where it was: the bin itself is each site's own.
    const placed = (pages: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(pages).map(([key, page]) => [
          key,
          key === ROOT ? { ...(page as object), parent: undefined } : page,
        ]),
      )
    expect(placed(here)).toEqual(placed(there))
    expect(here[ROOT]).toMatchObject({ trashed: true })
    expect(await new ExtensionItemRepository(b.db).ownerOf(CATALOGUE)).toBeUndefined()
  }, 180_000)
})
