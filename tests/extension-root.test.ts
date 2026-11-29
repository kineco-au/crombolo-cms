/**
 * Story 459: an extension that declares a root owns one place in the site. Install makes
 * its root page under the page at the parent path, refuses a path already answered, and
 * puts the pages it ships under the root with their own keys; the root keeps its segment
 * and cannot be moved or deleted while installed. What it ships says whose it is, and
 * removing it sends the root to the recycle bin, its types waiting there with it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { route } from '@crombolo/common'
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
  pageWarning,
  rootRemovalLine,
  routeAnswers,
  typeWarning,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type BundlePackageInfo,
  type ContentSet,
  exportBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { ownerLine, ownerOf } from '../packages/backoffice-host/plugin/extension-owner.js'
import { packDirectory } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

const PAGE_TOML = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
allow-children = ["page"]
`
const SHOP_ROOT_TOML = `[content-type]
alias = "shopRoot"
name = "Shop root"
`
const PRODUCT_TOML = `[content-type]
alias = "product"
name = "Product"
allow-at-root = true
allow-children = ["product"]
`
const SCHEMA: BundleFile[] = [
  { path: 'schema/content-types/shop-root.toml', text: SHOP_ROOT_TOML },
  { path: 'schema/content-types/product.toml', text: PRODUCT_TOML },
]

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
afterAll(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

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

const draft = (key: string, typeKey: string, parentKey: string | null, name: string) => ({
  key,
  contentTypeKey: typeKey,
  componentKey: null,
  parentKey,
  values: [],
  variants: [{ culture: null, segment: null, name }],
})

/** The payload a source site exports: Catalogue with Widget under it, and the types. */
let payload: BundleFile[] = []
beforeAll(async () => {
  const root = temp('extension-root-source')
  mkdirSync(join(root, 'schema', 'content-types'), { recursive: true })
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(root, 'schema', 'content-types', 'product.toml'), PRODUCT_TOML)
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
  await repo.createAndPublish(draft(CATALOGUE, type, null, 'Catalogue'), null)
  await repo.createAndPublish(draft(WIDGET, type, CATALOGUE, 'Widget'), null)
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
  payload = writeBundle(set as ContentSet, undefined, SCHEMA)
}, 120_000)

interface Fixture {
  name: string
  id: string
  label: string
  root?: { path: string; type: string }
  pages?: boolean
}

const SHOP: Fixture = {
  name: '@acme/shop',
  id: 'acme-shop',
  label: 'Shop',
  root: { path: '/shop', type: 'shopRoot' },
}

/** The package directory and its packed file. */
function packageFor(fixture: Fixture): { dir: string; file: string } {
  const info: BundlePackageInfo = {
    name: fixture.name,
    version: '1.0.0',
    id: fixture.id,
    label: fixture.label,
    peerRange: `^${VERSION}`,
    bundleType: 'extension',
    ...(fixture.root ? { root: fixture.root } : {}),
  }
  const files =
    fixture.pages === false ? payload.filter((file) => !file.path.startsWith('nodes/')) : payload
  const dir = temp(`package-${fixture.id}`)
  for (const file of writeBundlePackage(files, info)) {
    const target = join(dir, file.path)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, file.bytes ?? (file.text as string))
  }
  const file = join(temp('download'), `${fixture.id}-1.0.0.tgz`)
  writeFileSync(file, packDirectory(dir))
  return { dir, file }
}

/** A site with a page type, and whatever pages `pages` makes, before anything is installed. */
async function site(
  options: { routes?: unknown[]; pages?: (db: Db, type: string) => Promise<unknown> } = {},
) {
  const root = temp('extension-root-site')
  mkdirSync(join(root, 'schema', 'content-types'), { recursive: true })
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'a-site', dependencies: {} }))
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(root, 'schema', 'content-types', 'page.toml'), PAGE_TOML)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      // An install's content run backs Postgres up first: here a dump that does nothing.
      ...(dialectUnderTest === 'postgres' ? { pgDump: 'true' } : {}),
      ...(options.routes ? { routes: options.routes as never } : {}),
    },
  })
  open.push(h)
  const db = h.server.db
  const type = (await new ContentTypeRepository(db).byAlias('page'))?.key as string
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
  const admin = await localBundleAdmin(db, h.server.config, { install })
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
    expect((await owner(homeKey)).status).toBe(404)
    // The Management API's answer says so too.
    const read = await h.call(`${V1}/document/${CATALOGUE}`)
    expect(read.headers.get('crombolo-owned-by')).toBe('acme-shop')
    expect(read.headers.get('crombolo-owner-warning')).toBe(pageWarning('Shop'))
    const typeRead = await h.call(`${V1}/document-type/${type}`)
    expect(typeRead.headers.get('crombolo-owner-warning')).toBe(typeWarning('Shop'))
    expect((await h.call(`${V1}/document/${homeKey}`)).headers.get('crombolo-owned-by')).toBeNull()
  }, 120_000)

  test('removing it bins the root and its pages; its types wait until the bin is empty', async () => {
    const { h, db, root, admin, install } = await site({ pages: home })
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
    expect((await h.call(`${BACKOFFICE}/crombolo/api/extensions/owner/${CATALOGUE}`)).status).toBe(
      404,
    )
    const product = join(root, 'schema', 'content-types', 'product.toml')
    expect(existsSync(product)).toBe(true)
    expect(await new ContentTypeRepository(db).byAlias('product')).toBeDefined()

    // A restore works while its types are there.
    expect((await h.put(`${V1}/recycle-bin/document/${key}/restore`, {})).status).toBe(200)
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

  test('installed again with its root in the bin, the root comes back', async () => {
    const { db, admin, install } = await site({ pages: home })
    expect((await install(SHOP)).ok).toBe(true)
    expect((await admin.uninstall(ACTOR, '@acme/shop')).ok).toBe(true)
    const again = await install(SHOP)
    expect(again.ok, again.message).toBe(true)
    expect((await nodeOf(db, extensionRootKey('@acme/shop')))?.trashed).toBe(false)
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
