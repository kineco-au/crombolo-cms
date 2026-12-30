/**
 * Story 459: an extension that declares a root owns one place in the site. Install makes
 * its root page under the page at the parent path, refuses a path already answered, and
 * puts the pages it ships under the root with their own keys; the root keeps its segment
 * and cannot be moved or deleted while installed. What it ships says whose it is, and
 * removing it sends the root to the recycle bin, its types waiting there with it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { discoverBundles } from '@crombolo/backoffice-host/registry'
import { route } from '@crombolo/common'
import {
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  ExtensionItemRepository,
  NodeRepository,
} from '@crombolo/data'
import {
  type BundleActor,
  extensionRootKey,
  installExtension,
  localBundleAdmin,
  type PackageInstaller,
  pageWarning,
  recordMissedTypes,
  rootRemovalLine,
  routeAnswers,
  sweepExtensionTypes,
  syncSchemaDirectory,
  typeWarning,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type BundlePackageInfo,
  type ContentSet,
  exportBundle,
  loadBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { ownerLine, ownerOf } from '../packages/backoffice-host/plugin/extension-owner.js'
import { packDirectory } from './support/bundles.ts'
import { componentRoutes } from './support/component-routes.ts'
import { dialectUnderTest } from './support/db.ts'
import { PRODUCT_TYPE_FILE, productType, shopTypes } from './support/extension-types.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'
import { typesSavedAt } from './support/types-meanwhile.ts'

/** Story 543: the site content is made on has the extension, at the version installed. */
const CONTENT_SITE_HAS_IT = {
  install: async () => ({ ok: true as const }),
  uninstall: async () => ({ ok: true as const }),
}

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`
/** The source site's product type, as the one the extension ships. */
const SOURCE_PRODUCT = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const product = pageType({
  name: 'Product',
  allowAtRoot: true,
  get allowChildren() {
    return [product]
  },
  properties: { blurb: { type: textstring, name: 'Blurb' } },
})
`
const SCHEMA: BundleFile[] = shopTypes()

const CATALOGUE = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4b01'
const WIDGET = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4b02'

const ACTOR: BundleActor = {
  id: null,
  name: 'test',
  email: null,
  isAdmin: true,
  source: 'cli',
}

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
// Sites installed with `installExtension` carry a node_modules each: removing them is slow.
afterAll(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 60_000)

const temp = (prefix: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${prefix}-`))
  dirs.push(dir)
  return dir
}

/** Writes at the state the database is at, as a node that has caught up does. */
const documents = async (db: Db) => {
  const state = await currentSchemaState(db)
  return new DocumentRepository(db, {
    nodeState: { version: state.version, revision: state.revision },
  })
}

const draft = (
  key: string,
  typeKey: string,
  parentKey: string | null,
  name: string,
  values: { alias: string; culture: null; segment: null; value: unknown }[] = [],
) => ({
  key,
  contentTypeKey: typeKey,
  componentKey: null,
  parentKey,
  values,
  variants: [{ culture: null, segment: null, name }],
})

const blurb = (value: string) => [{ alias: 'blurb', culture: null, segment: null, value }]

/** The payload a source site exports: Catalogue with Widget under it, and the types. */
let payload: BundleFile[] = []
let exported: ContentSet
beforeAll(async () => {
  const root = temp('extension-root-source')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/product.type.ts': SOURCE_PRODUCT,
  })
  const source = await signedInServer({
    eachPublished: true,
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
  await repo.createAndPublish(draft(CATALOGUE, type, null, 'Catalogue', blurb('All of it')), null)
  await repo.createAndPublish(draft(WIDGET, type, CATALOGUE, 'Widget', blurb('A widget')), null)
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
  exported = set as ContentSet
  payload = writeBundle(exported, undefined, SCHEMA)
}, 120_000)

interface Fixture {
  name: string
  id: string
  label: string
  root?: { path: string; type: string }
  pages?: boolean
  version?: string
  /** The schema it ships, in place of the first version's. */
  schema?: BundleFile[]
  /** No content at all: a server half, and its root. */
  serverOnly?: boolean
  /** The files its payload is written with, in place of the types it ships. */
  writtenWith?: BundleFile[]
}

const SHOP: Fixture = {
  name: '@acme/shop',
  id: 'acme-shop',
  label: 'Shop',
  root: { path: '/shop', type: 'shopRoot' },
}

/** The package directory and its packed file. */
function packageFor(fixture: Fixture): { dir: string; file: string } {
  const version = fixture.version ?? '1.0.0'
  if (fixture.serverOnly) return serverOnlyPackage(fixture, version)
  const info: BundlePackageInfo = {
    name: fixture.name,
    version,
    id: fixture.id,
    label: fixture.label,
    peerRange: `^${VERSION}`,
    bundleType: 'extension',
    ...(fixture.root ? { root: fixture.root } : {}),
  }
  const shipped = fixture.writtenWith
    ? writeBundle(exported, undefined, fixture.writtenWith)
    : fixture.schema
      ? [...payload.filter((file) => !/^(schema|components)\//.test(file.path)), ...fixture.schema]
      : payload
  const files =
    fixture.pages === false ? shipped.filter((file) => !file.path.startsWith('nodes/')) : shipped
  const dir = temp(`package-${fixture.id}`)
  for (const file of writeBundlePackage(files, info)) {
    const target = join(dir, file.path)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, file.bytes ?? (file.text as string))
  }
  const file = join(temp('download'), `${fixture.id}-${version}.tgz`)
  writeFileSync(file, packDirectory(dir))
  return { dir, file }
}

/** A package with a server half and a root, and no content. */
function serverOnlyPackage(fixture: Fixture, version: string): { dir: string; file: string } {
  const dir = temp(`package-${fixture.id}`)
  mkdirSync(join(dir, 'src', 'server'), { recursive: true })
  writeFileSync(join(dir, 'src', 'server', 'index.ts'), 'export default () => ({})\n')
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: fixture.name,
      version,
      keywords: ['crombolo-extension'],
      exports: { '.': './src/server/index.ts' },
      files: ['src'],
      peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
      crombolo: {
        id: fixture.id,
        name: fixture.label,
        bundleType: 'extension',
        server: 'default',
        schemaVersion: 6,
        permissions: {},
        ...(fixture.root ? { root: fixture.root } : {}),
      },
    }),
  )
  const file = join(temp('download'), `${fixture.id}-${version}.tgz`)
  writeFileSync(file, packDirectory(dir))
  return { dir, file }
}

/** A site with a page type, and whatever pages `pages` makes, before anything is installed. */
async function site(
  options: {
    routes?: unknown[]
    files?: Record<string, string>
    pages?: (db: Db, type: string) => Promise<unknown>
    /** A site that takes its content only by a change (story 388). */
    locked?: boolean
    workspaces?: boolean
  } = {},
) {
  const root = temp('extension-root-site')
  writeFiles(root, {
    'package.json': JSON.stringify({ name: 'a-site', dependencies: {} }),
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    ...options.files,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      // An install's content run backs Postgres up first: here a dump that does nothing.
      ...(dialectUnderTest === 'postgres' ? { pgDump: 'true' } : {}),
      ...(options.routes ? componentRoutes(options.routes as never, join(root, 'components')) : {}),
      ...(options.locked ? { contentEditing: 'locked' as const } : {}),
      ...(options.workspaces ? { workspaces: true } : {}),
    },
  })
  open.push(h)
  const db = h.server.db
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  await options.pages?.(db, type)
  // What `bun add` does in an extension's root: the package lands in its node_modules.
  const packages = new Map<string, string>()
  const install: PackageInstaller = async (action, _specifier, where) => {
    const json = JSON.parse(await Bun.file(join(where, 'package.json')).text())
    json.dependencies ??= {}
    for (const [name, dir] of packages) {
      const target = join(where, 'node_modules', name)
      if (action === 'add') {
        if (!existsSync(dir)) continue
        mkdirSync(join(target, '..'), { recursive: true })
        cpSync(dir, target, { recursive: true })
        json.dependencies[name] = _specifier
      } else if (_specifier === name) {
        rmSync(target, { recursive: true, force: true })
        delete json.dependencies[name]
      }
    }
    writeFileSync(join(where, 'package.json'), JSON.stringify(json))
    return { ok: true, output: '' }
  }
  const admin = await localBundleAdmin(db, h.server.config, {
    install,
    extensionLock: CONTENT_SITE_HAS_IT,
  })
  const installed = async (fixture: Fixture) => {
    const { dir, file } = packageFor(fixture)
    packages.clear()
    packages.set(fixture.name, dir)
    return admin.install(ACTOR, { name: file, file: true, grant: [] })
  }
  return { h, db, root, type, admin, install: installed }
}

const home = async (db: Db, type: string) =>
  (await documents(db)).createAndPublish(
    draft('5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01', type, null, 'Home'),
    null,
  )

const nodeOf = (db: Db, key: string) => new NodeRepository(db).byKey(key)

describe(`an extension's root (${dialectUnderTest})`, () => {
  test('is made under the page at its parent path, and its pages under it with their keys', async () => {
    const { db, install } = await site({ pages: home })
    const outcome = await install(SHOP)
    expect(outcome.ok, outcome.message).toBe(true)
    expect(outcome.content?.applied, outcome.content?.message).toBe(true)
    const key = extensionRootKey('@acme/shop')
    const root = await nodeOf(db, key)
    const homePage = await nodeOf(db, '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01')
    expect(root?.text).toBe('shop')
    expect(root?.parentId).toBe(homePage?.id as number)
    const document = await (await documents(db)).byKey(key)
    expect(document?.contentTypeAlias).toBe('shopRoot')
    expect(document?.published).toBe(true)
    // The package's pages keep their keys, the top one under the root.
    expect((await nodeOf(db, CATALOGUE))?.parentId).toBe(root?.id as number)
    expect((await nodeOf(db, WIDGET))?.parentId).toBe((await nodeOf(db, CATALOGUE))?.id as number)
    const owned = await new ExtensionItemRepository(db).of('acme-shop')
    expect(owned.map((item) => `${item.kind} ${item.alias ?? item.path ?? item.key}`)).toEqual(
      expect.arrayContaining([
        'root /shop',
        `page ${CATALOGUE}`,
        `page ${WIDGET}`,
        'content-type shopRoot',
        'content-type product',
      ]),
    )
  }, 120_000)

  test('goes under a nested parent path', async () => {
    const docs = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c02'
    const { db, install } = await site({
      pages: async (db, type) => {
        await home(db, type)
        await (await documents(db)).createAndPublish(
          draft(docs, type, '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01', 'Docs'),
          null,
        )
      },
    })
    const outcome = await install({ ...SHOP, root: { path: '/docs/shop', type: 'shopRoot' } })
    expect(outcome.ok, outcome.message).toBe(true)
    const root = await nodeOf(db, extensionRootKey('@acme/shop'))
    expect(root?.parentId).toBe((await nodeOf(db, docs))?.id as number)
  }, 120_000)

  test('is refused, naming the path, where no page answers its parent', async () => {
    const { db, install } = await site()
    const outcome = await install(SHOP)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('no page answers /, which its root page goes under')
    expect(await nodeOf(db, extensionRootKey('@acme/shop'))).toBeUndefined()
    const nested = await install({ ...SHOP, root: { path: '/docs/shop', type: 'shopRoot' } })
    expect(nested.message).toContain('no page answers /docs')
  }, 120_000)

  test('is refused where a page, a site route or another extension answers its path', async () => {
    const { install } = await site({
      pages: async (db, type) => {
        await home(db, type)
        await (await documents(db)).createAndPublish(
          draft(
            '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c03',
            type,
            '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01',
            'Shop',
          ),
          null,
        )
      },
    })
    const page = await install(SHOP)
    expect(page.ok).toBe(false)
    expect(page.message).toContain('the page "Shop" answers there')

    const shop = await install({ ...SHOP, root: { path: '/store', type: 'shopRoot' } })
    expect(shop.ok, shop.message).toBe(true)
    const other = await install({
      name: '@acme/other',
      id: 'acme-other',
      label: 'Other',
      root: { path: '/store/more', type: 'shopRoot' },
      pages: false,
    })
    expect(other.ok).toBe(false)
    expect(other.message).toContain('the extension Shop owns /store')
  }, 120_000)

  test('is refused where a site route answers at or below its path', async () => {
    const { install } = await site({
      pages: home,
      routes: [route('/shop/:id', { GET: () => new Response('the site') })],
    })
    const outcome = await install(SHOP)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain("the site's route /shop/:id answers there")
    const kept = await site({
      pages: home,
      files: {
        'components/routes/shop.ts': `import { ok, route } from '@crombolo/common'

export const item = route('/shop/:id', { GET: () => ok(1) })
`,
      },
    })
    expect((await kept.install(SHOP)).message).toContain("the site's route /shop/:id answers there")
    expect(routeAnswers('/:slug', '/shop')).toBe(true)
    expect(routeAnswers('/blog/:id', '/shop')).toBe(false)
  }, 120_000)

  test('has the same key on two sites, derived from the name', async () => {
    const keys: string[] = []
    for (const _ of [1, 2]) {
      const { h, db, install } = await site({ pages: home })
      expect((await install(SHOP)).ok).toBe(true)
      const roots = await new ExtensionItemRepository(db).roots()
      keys.push(roots[0]?.key as string)
      expect(await nodeOf(db, CATALOGUE)).toBeDefined()
      await h.db.close()
      open.pop()
    }
    expect(keys[0]).toBe(keys[1] as string)
    expect(keys[0]).toBe(extensionRootKey('@acme/shop'))
  }, 240_000)

  test('keeps its segment, and is neither moved nor deleted while installed', async () => {
    const { h, db, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    const key = extensionRootKey('@acme/shop')
    const read = await h.json<{ values: unknown[]; variants: { name: string }[] }>(
      `${V1}/document/${key}`,
    )
    const save = (name: string) =>
      h.put(`${V1}/document/${key}`, {
        template: null,
        values: read.values,
        variants: [{ culture: null, segment: null, name }],
      })
    const renamed = await save('Our shop')
    expect(renamed.status).toBe(400)
    expect(await renamed.text()).toContain(
      'its address stays /shop while the extension is installed',
    )
    expect((await save('Shop')).status).toBe(200)

    const refusal =
      'This page is the root of the extension Shop, which owns /shop: it cannot be moved or deleted while the extension is installed.'
    const moved = await h.put(`${V1}/document/${key}/move`, { target: null })
    expect(moved.status).toBe(409)
    expect(await moved.text()).toContain(refusal)
    const trashed = await h.put(`${V1}/document/${key}/move-to-recycle-bin`, {})
    expect(trashed.status).toBe(409)
    expect(await trashed.text()).toContain(refusal)
    const deleted = await h.del(`${V1}/document/${key}`)
    expect(deleted.status).toBe(409)
    // The page above it would take it along.
    const above = await h.put(
      `${V1}/document/5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01/move-to-recycle-bin`,
      {},
    )
    expect(above.status).toBe(409)
    expect((await above.json()).detail).toContain('"Home" holds the root of the extension Shop')
    expect((await nodeOf(db, key))?.trashed).toBe(false)
    // A page under it is the site's to move.
    expect((await h.put(`${V1}/document/${WIDGET}/move-to-recycle-bin`, {})).status).toBe(200)
  }, 120_000)

  test('what it ships names it, to the back office and to tools', async () => {
    const { h, db, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    const owner = (key: string) => h.call(`${BACKOFFICE}/crombolo/api/extensions/owner/${key}`)
    const page = await (await owner(CATALOGUE)).json()
    expect(page).toEqual({
      extension: { id: 'acme-shop', name: 'Shop' },
      kind: 'page',
      warning:
        'This content belongs to the extension Shop. Any changes here are lost if the extension is reinstalled or upgraded.',
    })
    expect((await (await owner(extensionRootKey('@acme/shop'))).json()).kind).toBe('root')
    const type = (await new ContentTypeRepository(db).byAlias('product'))?.key as string
    expect((await (await owner(type)).json()).warning).toBe(
      'This type belongs to the extension Shop. Any changes here are lost if the extension is reinstalled or upgraded.',
    )
    const homeKey = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01'
    expect(await (await owner(homeKey)).json()).toBeNull()
    // The Management API's answer says so too.
    const read = await h.call(`${V1}/document/${CATALOGUE}`)
    expect(read.headers.get('crombolo-owned-by')).toBe('acme-shop')
    expect(read.headers.get('crombolo-owner-warning')).toBe(pageWarning('Shop'))
    const typeRead = await h.call(`${V1}/document-type/${type}`)
    expect(typeRead.headers.get('crombolo-owner-warning')).toBe(typeWarning('Shop'))
    expect((await h.call(`${V1}/document/${homeKey}`)).headers.get('crombolo-owned-by')).toBeNull()
  }, 120_000)

  test('removing it bins the root and its pages; its types wait until the bin is empty', async () => {
    const { h, db, root, type, admin, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    const key = extensionRootKey('@acme/shop')
    const listed = (await admin.installed()).items.find((item) => item.id === 'acme-shop')
    expect(listed?.root?.pages).toBe(2)
    expect(listed?.root?.warning).toBe(
      'Its root, shop (/shop), and the 2 pages under it, go to the recycle bin.',
    )
    const removed = await admin.uninstall(ACTOR, '@acme/shop')
    expect(removed.ok, removed.message).toBe(true)
    expect(removed.message).toContain(
      'Its root, shop (/shop), and the 2 pages under it are in the recycle bin.',
    )
    for (const page of [key, CATALOGUE, WIDGET])
      expect((await nodeOf(db, page))?.trashed).toBe(true)
    // Nothing guards it now, and nothing names it.
    const unowned = await h.call(`${BACKOFFICE}/crombolo/api/extensions/owner/${CATALOGUE}`)
    expect(unowned.status).toBe(200)
    expect(await unowned.json()).toBeNull()
    const product = join(root, PRODUCT_TYPE_FILE)
    expect(existsSync(product)).toBe(true)
    expect(await new ContentTypeRepository(db).byAlias('product')).toBeDefined()

    // A restore works while its types are there.
    expect((await h.put(`${V1}/recycle-bin/document/${key}/restore`, {})).status).toBe(200)
    expect((await nodeOf(db, key))?.trashed).toBe(false)
    expect((await h.put(`${V1}/document/${key}/move-to-recycle-bin`, {})).status).toBe(200)
    // Back where it was, named as the back office's Restore names it, though Home's type
    // does not allow it; anywhere else the type's rules still hold.
    const other = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c09'
    await (await documents(db)).createAndPublish(draft(other, type, null, 'Other'), null)
    const elsewhere = await h.put(`${V1}/recycle-bin/document/${key}/restore`, {
      target: { id: other },
    })
    expect(elsewhere.status).toBe(400)
    expect(await elsewhere.text()).toContain('Shop root')
    const back = await h.put(`${V1}/recycle-bin/document/${key}/restore`, {
      target: { id: '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01' },
    })
    expect(back.status, await back.clone().text()).toBe(200)
    expect((await nodeOf(db, key))?.trashed).toBe(false)
    expect((await h.put(`${V1}/document/${key}/move-to-recycle-bin`, {})).status).toBe(200)

    expect((await h.del(`${V1}/recycle-bin/document`)).status).toBe(200)
    const items = new ExtensionItemRepository(db)
    for (let i = 0; i < 100 && (await items.removedTypes()).length > 0; i++) await Bun.sleep(100)
    expect(existsSync(product)).toBe(false)
    expect(await new ContentTypeRepository(db).byAlias('product')).toBeUndefined()
    expect(await new ContentTypeRepository(db).byAlias('shopRoot')).toBeUndefined()
    expect(await new ExtensionItemRepository(db).removedTypes()).toEqual([])
  }, 120_000)

  test('stays, all of it, while a page outside signs in on one of its pages (story 816)', async () => {
    const { h, db, admin, install, type } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    const members = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c08'
    await (await documents(db)).createAndPublish(draft(members, type, null, 'Members'), null)
    expect((await h.post(`${V1}/member-group`, { name: 'Subscribers' })).status).toBe(201)
    const rule = (login: string) => ({
      memberUserNames: [],
      memberGroupNames: ['Subscribers'],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    const at = `${V1}/document/${members}/public-access`
    expect((await h.post(at, rule(WIDGET))).status).toBeLessThan(300)
    const says =
      '@acme/shop was not removed. Used as the sign-in or no-access page of "Members". Give that page another first.'
    const refused = await admin.uninstall(ACTOR, '@acme/shop')
    expect(refused).toMatchObject({ ok: false, message: says })
    const withContent = await admin.uninstall(ACTOR, '@acme/shop', { dropContent: true })
    expect(withContent.ok).toBe(false)
    expect(withContent.message).toContain('Used as the sign-in or no-access page of "Members".')
    expect((await admin.installed()).items.some((item) => item.id === 'acme-shop')).toBe(true)
    for (const page of [extensionRootKey('@acme/shop'), CATALOGUE, WIDGET])
      expect((await nodeOf(db, page))?.trashed).toBe(false)

    const other = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c09'
    await (await documents(db)).createAndPublish(draft(other, type, null, 'Other'), null)
    expect((await h.put(at, rule(other))).status).toBe(200)
    const removed = await admin.uninstall(ACTOR, '@acme/shop', { dropContent: true })
    expect(removed.ok, removed.message).toBe(true)
  }, 120_000)

  test('installed again with its root in the bin, the root comes back', async () => {
    const { db, admin, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    expect((await admin.uninstall(ACTOR, '@acme/shop')).ok).toBe(true)
    const again = await install(SHOP)
    expect(again.ok, again.message).toBe(true)
    expect((await nodeOf(db, extensionRootKey('@acme/shop')))?.trashed).toBe(false)
  }, 120_000)
})

describe(`an extension's page types (${dialectUnderTest}, story 509)`, () => {
  test("installs a page type's .type.ts into components/, and the type exists", async () => {
    const { db, root, install } = await site({ pages: home })
    const outcome = await install({ ...SHOP, pages: false })
    expect(outcome.ok, outcome.message).toBe(true)
    expect(readFileSync(join(root, PRODUCT_TYPE_FILE), 'utf8')).toContain('blurb:')
    expect(existsSync(join(root, 'components', 'content-types', 'shopRoot.type.ts'))).toBe(true)
    const types = new ContentTypeRepository(db)
    expect((await types.byAlias('product'))?.properties.map((p) => p.alias)).toEqual(['blurb'])
    expect(await types.byAlias('shopRoot')).toBeDefined()
  }, 120_000)

  test('a data type written for an earlier release comes in converted (story 630)', async () => {
    const { db, install } = await site({ pages: home })
    const rating = {
      path: 'components/data-types/shopRating.type.ts',
      text: `import { dataType } from '@crombolo/crombolo/schema'

export const shopRating = dataType({
  name: 'Shop rating',
  editor: 'Umbraco.Slider',
  editorUi: 'Umb.PropertyEditorUi.Slider',
  config: { enableRange: true, minVal: 1, maxVal: 5 },
})
`,
    }
    const outcome = await install({ ...SHOP, writtenWith: [...SCHEMA, rating] })
    expect(outcome.ok, outcome.message).toBe(true)
    expect(await new DataTypeRepository(db).byAlias('shopRating')).toMatchObject({
      editorAlias: 'Umbraco.Slider.Range',
      editorUiAlias: 'Umb.PropertyEditorUi.Slider.Range',
      values: [{ alias: 'validationRange', value: { min: 1, max: 5 } }],
    })
  }, 120_000)

  test('its data and media types name it, and go with it once nothing uses them', async () => {
    const { h, db, root, admin, install } = await site({ pages: home })
    const ratingFile = 'components/data-types/Shop/shopRating.type.ts'
    const brochureFile = 'components/media-types/shopBrochure.type.ts'
    const outcome = await install({
      ...SHOP,
      writtenWith: [
        {
          path: ratingFile,
          text: `import { dataType } from '@crombolo/crombolo/schema'

export const shopRating = dataType({
  name: 'Shop rating',
  editor: 'Umbraco.Integer',
  editorUi: 'Umb.PropertyEditorUi.Integer',
})
`,
        },
        {
          path: brochureFile,
          text: `import { mediaType } from '@crombolo/crombolo/schema'

export const shopBrochure = mediaType({ name: 'Shop brochure' })
`,
        },
        ...shopTypes(
          `import { shopRating } from '../data-types/Shop/shopRating.type.ts'\n${productType().replace(
            '  properties: {',
            "  properties: {\n    rating: { type: shopRating, name: 'Rating' },",
          )}`,
        ),
      ],
    })
    expect(outcome.content?.applied, outcome.content?.message).toBe(true)
    const items = new ExtensionItemRepository(db)
    const kinds = async () => (await items.of('acme-shop')).map((item) => [item.kind, item.alias])
    expect(await kinds()).toContainEqual(['data-type', 'shopRating'])
    expect(await kinds()).toContainEqual(['media-type', 'shopBrochure'])
    const rating = (await new DataTypeRepository(db).byAlias('shopRating'))?.key as string

    // An install by an earlier release missed them: the site records them as it starts.
    const all = await kinds()
    await items.forget(
      'acme-shop',
      (await items.of('acme-shop')).filter((item) => /^(data|media)-type$/.test(item.kind)),
    )
    expect(await kinds()).not.toContainEqual(['data-type', 'shopRating'])
    await recordMissedTypes(db, discoverBundles(root).bundles)
    expect(await kinds()).toEqual(all)

    const owner = await h.call(`${BACKOFFICE}/crombolo/api/extensions/owner/${rating}`)
    expect((await owner.json()).warning).toBe(typeWarning('Shop'))

    // A type of the site's own takes the data type up, which keeps it when the extension goes.
    const review = join(root, 'components/content-types/review.type.ts')
    writeFileSync(
      review,
      `import { pageType } from '@crombolo/crombolo/schema'
import { shopRating } from '../data-types/Shop/shopRating.type.ts'

export const review = pageType({
  name: 'Review',
  properties: { stars: { type: shopRating, name: 'Stars' } },
})
`,
    )
    const sync = () =>
      syncSchemaDirectory(db, h.server.config, {
        nodeId: h.server.config.nodeId,
        revision: h.server.config.schemaRevision,
      })
    expect((await sync()).problems).toEqual([])
    expect((await admin.uninstall(ACTOR, '@acme/shop')).ok).toBe(true)
    expect((await h.del(`${V1}/recycle-bin/document`)).status).toBe(200)
    for (let i = 0; i < 100 && existsSync(join(root, PRODUCT_TYPE_FILE)); i++) await Bun.sleep(100)
    expect(existsSync(join(root, PRODUCT_TYPE_FILE))).toBe(false)
    expect(existsSync(join(root, brochureFile))).toBe(false)
    expect(existsSync(join(root, ratingFile))).toBe(true)

    rmSync(review)
    expect((await sync()).problems).toEqual([])
    for (let i = 0; i < 100 && (await items.removedTypes()).length > 1; i++) await Bun.sleep(100)
    expect(await sweepExtensionTypes(db, h.server.config)).toEqual(['shopRating'])
    expect(existsSync(join(root, ratingFile))).toBe(false)
    expect(await items.removedTypes()).toEqual([])
  }, 120_000)

  test('is refused when it lists a file under components/ that is not a .type.ts', async () => {
    const { db, root, install } = await site({ pages: home })
    const view = {
      path: 'components/content-types/product.tsx',
      text: 'export default () => null\n',
    }
    const fixture = { ...SHOP, writtenWith: [...SCHEMA, view] }
    expect(loadBundle(packageFor(fixture).dir).problems.map((p) => p.message)).toContain(
      'it is an extension, whose components live in its package and render in its own process, and it lists files under components/ that are not definitions',
    )
    const outcome = await install(fixture)
    expect(outcome.content?.applied).toBe(false)
    expect(existsSync(join(root, PRODUCT_TYPE_FILE))).toBe(false)
    expect(await new ContentTypeRepository(db).byAlias('product')).toBeUndefined()
  }, 120_000)
})

const SHOP_V2: Fixture = {
  ...SHOP,
  version: '2.0.0',
  schema: shopTypes(productType('price')),
}

/** A page's value as the Management API reads it. */
const fieldOf = async (h: Harness, key: string, alias: string, workspace?: string) =>
  (
    await h.json<{ values: { alias: string; value: unknown }[] }>(`${V1}/document/${key}`, {
      headers: workspace ? { 'crombolo-workspace': workspace } : {},
    })
  ).values.find((value) => value.alias === alias)?.value

/** A page's value as it stands in the database, past the server's caches. */
const storedField = async (db: Db, key: string, alias: string) =>
  (await (await documents(db)).byKey(key))?.values.find((value) => value.alias === alias)?.value

/** Saves a page's blurb through the Management API, as an editor does. */
async function editBlurb(h: Harness, key: string, value: string) {
  const read = await h.json<{ values: { alias: string }[]; variants: { name: string }[] }>(
    `${V1}/document/${key}`,
  )
  const saved = await h.put(`${V1}/document/${key}`, {
    template: null,
    values: [{ alias: 'blurb', culture: null, segment: null, value }],
    variants: read.variants.map((variant) => ({
      culture: null,
      segment: null,
      name: variant.name,
    })),
  })
  expect(saved.status, await saved.clone().text()).toBe(200)
}

/** The site's own change to a type the extension ships: a field added, synced in. */
async function addFieldHere(h: Harness, root: string) {
  writeFileSync(join(root, PRODUCT_TYPE_FILE), productType('extra'))
  writeFileSync(join(root, 'schema', 'schema.ts'), schemaTs('1.1.0'))
  const report = await syncSchemaDirectory(h.server.db, h.server.config, {
    nodeId: h.server.config.nodeId,
    revision: h.server.config.schemaRevision,
  })
  expect(report.action, report.reason).toBe('applied')
}

describe(`an extension's upgrade (${dialectUnderTest})`, () => {
  test('names what the site changed since install, then replaces it with the new version', async () => {
    const { h, db, root, admin, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    expect((await admin.upgradePreview('@acme/shop'))?.lines).toEqual([
      'Nothing Shop ships has been changed here since it was installed.',
    ])
    await editBlurb(h, WIDGET, 'Edited here')
    await addFieldHere(h, root)
    const preview = await admin.upgradePreview('@acme/shop')
    expect(preview?.pages).toEqual([{ key: WIDGET, name: 'Widget' }])
    expect(preview?.types.map((type) => `${type.kind} ${type.alias}`)).toEqual([
      'content-type product',
    ])
    expect(preview?.fields).toEqual([{ type: 'product', alias: 'extra' }])
    expect(preview?.lines).toEqual([
      'The page "Widget" was changed here since Shop was installed: the upgrade replaces it with the new version\'s.',
      'The content type "product" was changed here since Shop was installed: the upgrade replaces it with the new version\'s.',
      'The field "extra" this site added to "product" goes with the upgrade, and its values with it.',
    ])
    // Read only: nothing has changed.
    expect(await fieldOf(h, WIDGET, 'blurb')).toBe('Edited here')
    // The same answer for the back office, and 404 for nothing installed.
    const asked = await h.call(
      `${BACKOFFICE}/crombolo/api/extensions/installed/${encodeURIComponent('@acme/shop')}/upgrade`,
    )
    expect(((await asked.json()) as { lines: string[] }).lines).toEqual(preview?.lines as string[])
    expect(
      (await h.call(`${BACKOFFICE}/crombolo/api/extensions/installed/nothing/upgrade`)).status,
    ).toBe(404)

    const upgraded = await install(SHOP_V2)
    expect(upgraded.ok, upgraded.message).toBe(true)
    expect(upgraded.content?.applied, upgraded.content?.message).toBe(true)
    expect(await storedField(db, WIDGET, 'blurb')).toBe('A widget')
    expect(await storedField(db, CATALOGUE, 'blurb')).toBe('All of it')
    const product = await new ContentTypeRepository(db).byAlias('product')
    const fields = (product?.properties ?? []).map((property) => property.alias)
    expect(fields).toContain('price')
    expect(fields).not.toContain('extra')
    expect(readFileSync(join(root, PRODUCT_TYPE_FILE), 'utf8')).toContain('price:')
    // Nothing else of the site's is touched: Home, and the root's place.
    expect((await nodeOf(db, '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01'))?.trashed).toBe(false)
    expect((await nodeOf(db, CATALOGUE))?.parentId).toBe(
      (await nodeOf(db, extensionRootKey('@acme/shop')))?.id as number,
    )
    expect((await admin.upgradePreview('@acme/shop'))?.lines).toEqual([
      'Nothing Shop ships has been changed here since it was installed.',
    ])
  }, 180_000)
})

describe(`an extension on a locked site (${dialectUnderTest}, story 388)`, () => {
  test('install, upgrade and remove make their own content changes there, and nothing else', async () => {
    const { h, db, admin, install } = await site({ pages: home, locked: true })
    const key = extensionRootKey('@acme/shop')
    const installed = await install(SHOP)
    expect(installed.ok, installed.message).toBe(true)
    expect(installed.content?.applied, installed.content?.message).toBe(true)
    expect((await nodeOf(db, key))?.trashed).toBe(false)
    expect((await nodeOf(db, WIDGET))?.parentId).toBe((await nodeOf(db, CATALOGUE))?.id as number)
    // The site's own editing stays locked.
    const refused = await h.put(`${V1}/document/${WIDGET}`, {
      template: null,
      values: blurb('Edited here'),
      variants: [{ culture: null, segment: null, name: 'Widget' }],
    })
    expect(refused.status).not.toBe(200)
    expect(await fieldOf(h, WIDGET, 'blurb')).toBe('A widget')

    const upgraded = await install(SHOP_V2)
    expect(upgraded.ok, upgraded.message).toBe(true)
    expect(upgraded.content?.applied, upgraded.content?.message).toBe(true)
    const product = await new ContentTypeRepository(db).byAlias('product')
    expect((product?.properties ?? []).map((property) => property.alias)).toContain('price')

    const removed = await admin.uninstall(ACTOR, '@acme/shop')
    expect(removed.ok, removed.message).toBe(true)
    for (const page of [key, CATALOGUE, WIDGET])
      expect((await nodeOf(db, page))?.trashed).toBe(true)
    expect(await new ExtensionItemRepository(db).ownerOf(CATALOGUE)).toBeUndefined()
  }, 180_000)
})

describe(`an extension with a root and no content (${dialectUnderTest})`, () => {
  test('installs with its root page under the parent, and removing it bins the root', async () => {
    const { db, admin, install } = await site({ pages: home })
    const fixture: Fixture = {
      name: '@acme/routes',
      id: 'acme-routes',
      label: 'Routes',
      root: { path: '/routes', type: 'contentPage' },
      serverOnly: true,
    }
    const outcome = await install(fixture)
    expect(outcome.ok, outcome.message).toBe(true)
    expect(outcome.content).toBeUndefined()
    const key = extensionRootKey('@acme/routes')
    const root = await nodeOf(db, key)
    expect(root?.text).toBe('routes')
    expect(root?.parentId).toBe(
      (await nodeOf(db, '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01'))?.id as number,
    )
    expect(
      (await new ExtensionItemRepository(db).of('acme-routes')).map((item) => item.kind),
    ).toEqual(['root'])
    const removed = await admin.uninstall(ACTOR, '@acme/routes')
    expect(removed.ok, removed.message).toBe(true)
    expect(removed.message).toContain('Its root, routes (/routes), is in the recycle bin.')
    expect((await nodeOf(db, key))?.trashed).toBe(true)
  }, 120_000)

  test('is refused, and removed again, where no page answers its parent', async () => {
    const { db, install } = await site()
    const outcome = await install({
      name: '@acme/routes',
      id: 'acme-routes',
      label: 'Routes',
      root: { path: '/routes', type: 'contentPage' },
      serverOnly: true,
    })
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('no page answers /, which its root page goes under')
    expect(await nodeOf(db, extensionRootKey('@acme/routes'))).toBeUndefined()
  }, 120_000)
})

describe(`an extension installed elsewhere, its root placed after (${dialectUnderTest})`, () => {
  const ROUTES: Fixture = {
    name: '@acme/routes',
    id: 'acme-routes',
    label: 'Routes',
    root: { path: '/routes', type: 'contentPage' },
    serverOnly: true,
  }
  /** Installed as a host installs it, into its root with nothing placed, then read again. */
  const installedElsewhere = async (where: Awaited<ReturnType<typeof site>>, fixture: Fixture) => {
    const { file } = packageFor(fixture)
    const installed = await installExtension(where.root, { name: fixture.name, file })
    expect(installed.ok, JSON.stringify(installed)).toBe(true)
    return localBundleAdmin(where.db, where.h.server.config)
  }

  test('is checked without anything placed, then placed once, under the page at its parent', async () => {
    const where = await site({ pages: home })
    const admin = await installedElsewhere(where, ROUTES)
    const key = extensionRootKey('@acme/routes')
    expect(await nodeOf(where.db, key)).toBeUndefined()
    const checked = await admin.placeRoot(ACTOR, '@acme/routes', { check: true })
    expect([checked.ok, checked.message]).toEqual([true, 'Routes can have /routes.'])
    expect(await nodeOf(where.db, key)).toBeUndefined()
    expect(checked.placed).toBeUndefined()
    const placed = await admin.placeRoot(ACTOR, '@acme/routes')
    expect([placed.ok, placed.placed, placed.message]).toEqual([
      true,
      true,
      "Routes's root page is at /routes.",
    ])
    const root = await nodeOf(where.db, key)
    expect(root?.text).toBe('routes')
    expect(root?.parentId).toBe(
      (await nodeOf(where.db, '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4c01'))?.id as number,
    )
    // Again, it keeps the page it made.
    expect((await admin.placeRoot(ACTOR, '@acme/routes')).ok).toBe(true)
    expect((await nodeOf(where.db, key))?.id).toBe(root?.id as number)
  }, 120_000)

  test('is placed though a type is saved while it is (story 1069)', async () => {
    const where = await site({ pages: home })
    const admin = await installedElsewhere(where, ROUTES)
    const made = [DocumentRepository.prototype, 'create'] as const
    const { answer, meanwhile } = await typesSavedAt(
      where.db,
      where.h.server.schema.nodeState,
      made,
      () => admin.placeRoot(ACTOR, '@acme/routes'),
    )
    expect([answer.ok, answer.message]).toEqual([true, "Routes's root page is at /routes."])
    expect(meanwhile).toBe(false)
  }, 120_000)

  test('is refused, saying why, with no page at its parent or no type of that name', async () => {
    const bare = await site()
    const unparented = await (await installedElsewhere(bare, ROUTES)).placeRoot(
      ACTOR,
      '@acme/routes',
      { check: true },
    )
    expect(unparented.ok).toBe(false)
    expect(unparented.message).toContain('no page answers /, which its root page goes under')
    const where = await site({ pages: home })
    const untyped = await (
      await installedElsewhere(where, { ...ROUTES, root: { path: '/routes', type: 'nothing' } })
    ).placeRoot(ACTOR, '@acme/routes')
    expect(untyped).toMatchObject({
      ok: false,
      status: 409,
      message: `Routes's root page is of the type "nothing", which neither the site nor the extension has.`,
    })
    expect(await nodeOf(where.db, extensionRootKey('@acme/routes'))).toBeUndefined()
  }, 120_000)

  test('one that owns no part of the site, or none installed, says so', async () => {
    const where = await site({ pages: home })
    const admin = await installedElsewhere(where, { ...ROUTES, root: undefined })
    const none = await admin.placeRoot(ACTOR, '@acme/routes')
    expect([none.ok, none.placed, none.message]).toEqual([
      true,
      undefined,
      'Routes owns no part of the site.',
    ])
    expect((await admin.placeRoot(ACTOR, '@acme/other')).status).toBe(404)
  }, 120_000)

  test('removed elsewhere, its root goes to the recycle bin by its id, once', async () => {
    const where = await site({ pages: home })
    const admin = await installedElsewhere(where, ROUTES)
    expect((await admin.placeRoot(ACTOR, '@acme/routes')).ok).toBe(true)
    const key = extensionRootKey('@acme/routes')
    // Still installed: its root stays until it is removed.
    expect(await admin.removeRoot(ACTOR, 'acme-routes')).toMatchObject({ ok: false, status: 409 })
    expect((await nodeOf(where.db, key))?.trashed).toBeFalsy()

    // Removed as a host removes it: its line out of the record, its folder gone.
    const record = join(where.root, 'crombolo.extensions.json')
    const lines = JSON.parse(readFileSync(record, 'utf8')) as Record<string, unknown>
    delete lines['acme-routes']
    writeFileSync(record, JSON.stringify(lines))
    rmSync(join(where.root, 'extensions', 'acme-routes'), { recursive: true, force: true })
    const after = await localBundleAdmin(where.db, where.h.server.config)

    const removed = await after.removeRoot(ACTOR, 'acme-routes')
    expect([removed.ok, removed.removed, removed.message]).toEqual([
      true,
      true,
      'Its root, routes (/routes), is in the recycle bin.',
    ])
    expect((await nodeOf(where.db, key))?.trashed).toBe(true)
    expect(await after.removeRoot(ACTOR, 'acme-routes')).toMatchObject({
      ok: true,
      message: '"acme-routes" owns no root here.',
    })
  }, 120_000)
})

describe(`what it ships, read in a workspace (${dialectUnderTest})`, () => {
  test('names its owner as it does in Main', async () => {
    const { h, db, install } = await site({ pages: home, workspaces: true })
    expect((await install(SHOP)).ok).toBe(true)
    const opened = await h.call(`${BACKOFFICE}/crombolo/api/workspaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Spring' }),
    })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const workspace = ((await opened.json()) as { key: string }).key
    const type = (await new ContentTypeRepository(db).byAlias('product'))?.key as string
    for (const [path, key] of [
      ['document', CATALOGUE],
      ['document', extensionRootKey('@acme/shop')],
      ['document-type', type],
    ] as const) {
      const read = (headers: Record<string, string>) =>
        Promise.all([
          h.call(`${BACKOFFICE}/crombolo/api/extensions/owner/${key}`, { headers }),
          h.call(`${V1}/${path}/${key}`, { headers }),
        ])
      const [ownerShared, itemShared] = await read({})
      const [ownerThere, itemThere] = await read({ 'crombolo-workspace': workspace })
      expect(itemThere.status, await itemThere.clone().text()).toBe(200)
      expect(await ownerThere.json()).toEqual(await ownerShared.json())
      for (const header of ['crombolo-owned-by', 'crombolo-owner-warning'])
        expect(itemThere.headers.get(header)).toBe(itemShared.headers.get(header))
      expect(itemThere.headers.get('crombolo-owner-warning')).toBeTruthy()
    }
  }, 120_000)
})

describe('the owner line', () => {
  test('is the warning the server gives, and nothing for the site’s own', async () => {
    expect(ownerLine({ warning: pageWarning('Shop') })).toBe(pageWarning('Shop'))
    expect(ownerLine(null)).toBeNull()
    const asked: string[] = []
    const fetcher = (async (url: string) => {
      asked.push(url)
      return url.endsWith('/none')
        ? new Response('Not Found', { status: 404 })
        : Response.json({ warning: typeWarning('Shop') })
    }) as unknown as typeof fetch
    expect(await ownerOf('a-type', fetcher)).toEqual({ warning: typeWarning('Shop') })
    expect(await ownerOf('a-type', fetcher)).toEqual({ warning: typeWarning('Shop') })
    expect(await ownerOf('none', fetcher)).toBeNull()
    expect(asked).toEqual([
      '/umbraco/crombolo/api/extensions/owner/a-type',
      '/umbraco/crombolo/api/extensions/owner/none',
    ])
  })

  test('a remove says how many pages go with the root', () => {
    expect(rootRemovalLine({ name: 'Shop', path: '/shop', pages: 0 })).toBe(
      'Its root, Shop (/shop), goes to the recycle bin.',
    )
    expect(rootRemovalLine({ name: 'Shop', path: '/shop', pages: 1 })).toBe(
      'Its root, Shop (/shop), and the page under it, go to the recycle bin.',
    )
  })
})
