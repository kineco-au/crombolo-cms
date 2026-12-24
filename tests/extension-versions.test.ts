/**
 * Story 462: a change touching an extension's items names the extension and the version
 * installed where it was made, and waits on a site running an older one until it upgrades.
 * Newer there, or missing, it is refused before anything is staged; an item only the
 * receiving site's extension owns is refused too. Where it is made, a workspace based before
 * an upgrade has each extension item it changed to settle at its merge.
 *
 * The two sites run side by side: on Postgres the second is given a database of its own.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  ExtensionItemRepository,
  NodeRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  type BundleActor,
  localBundleAdmin,
  type PackageInstaller,
  REMOTE_API_PATH,
  VERSION,
  writeNpmTarball,
} from '@crombolo/server'
import {
  type BundleFile,
  type ChangeBundle,
  type ContentSet,
  exportBundle,
  writeBundle,
  writeBundlePackage,
  writeChangeBundle,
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
import { untar } from './support/tar.ts'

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
  properties: {
    blurb: { type: textstring, name: 'Blurb' },
  },
})
`
const schemaOf = (product: string): BundleFile[] => shopTypes(product)
const PRODUCT = productType()
const PRODUCT_V2 = productType('price')

const HOME = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4e01'
const CATALOGUE = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4e02'
const WIDGET = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4e03'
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
/** The runs' databases a second site was given one beside, each dropped once the file is done. */
const besides: string[] = []
afterAll(async () => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  for (const base of besides) {
    const url = new URL(base)
    const admin = new Bun.SQL({ url: base, max: 1 })
    await admin
      .unsafe(`DROP DATABASE IF EXISTS "${url.pathname.slice(1)}_beside" WITH (FORCE)`)
      .catch(() => {})
      .finally(() => admin.close().catch(() => {}))
  }
  // Postgres is slow to drop a database under a full run's load.
}, 120_000)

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

/** The pages the package ships, at version 1 and (Widget's blurb changed) at version 2. */
let payload: BundleFile[] = []
let payloadV2: BundleFile[] = []
beforeAll(async () => {
  const root = temp('versions-source')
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
  const v1 = set as ContentSet
  payload = pagesOf(v1)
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

/** The package at a version, packed. */
function packed(version: string, pages: BundleFile[], product: string) {
  const dir = temp(`versions-package-${version}`)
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
  const file = join(temp('versions-download'), `acme-shop-${version}.tgz`)
  writeFileSync(file, packDirectory(dir))
  return { dir, file }
}
const V1_PACKAGE = () => packed('1.0.0', payload, PRODUCT)
const V2_PACKAGE = () => packed('2.0.0', payloadV2, PRODUCT_V2)

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** What a change bundle carries, read back. */
function carried(bundle: Bytes): ChangeBundle {
  const json = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
  return JSON.parse(new TextDecoder().decode(json)) as ChangeBundle
}

/** A change bundle packed again as given, its hash taken anew. */
function repacked(change: ChangeBundle): Bytes {
  const encoder = new TextEncoder()
  const bytes = writeNpmTarball(
    writeChangeBundle(change, new Map()).map((file) => ({
      path: file.path,
      bytes: file.bytes ?? encoder.encode(file.text ?? ''),
    })),
  )
  return { bytes, sha: new Bun.CryptoHasher('sha256').update(bytes).digest('hex') }
}

/** One copy of the site, holding Home. */
async function site() {
  const root = temp('versions-site')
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
  const pageType = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  await (await documents(db)).createAndPublish(draft(HOME, pageType, null, 'Home'), null)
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
  const admin = await localBundleAdmin(db, h.server.config, { install: installer })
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
  /** The newest change, as bytes. */
  const newest = async () => {
    const listed = (await (await remote('changes')).json()) as {
      items: Array<{ id: string; key: string }>
    }
    const made = listed.items[0] as { id: string; key: string }
    const response = await remote(`changes/${made.id}/bundle`)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    } as Bytes
  }
  /** A change sent here: `?stage=true`, `?check=true`, or nothing for a one-step apply. */
  const put = async (bundle: Bytes, query = '') => {
    const response = await remote(`changes${query}`, {
      method: 'PUT',
      body: bundle.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': bundle.sha, 'content-type': 'application/gzip' },
    })
    return {
      status: response.status,
      body: (await response.json()) as {
        workspace?: string | null
        ok?: boolean
        refused?: boolean
        skipped?: string[]
        conflicts?: Array<{ item: string; says: string }>
        waiting?: Array<{ item: string; says: string }>
      },
    }
  }
  const merge = (workspace: string, accept: string[] = []) =>
    send('POST', `${WORKSPACES}/${workspace}/publish`, { accept })
  /** Staged and merged, as a change already held here goes. */
  const stageAndMerge = async (bundle: Bytes) => {
    const staged = await put(bundle, '?stage=true')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    if (staged.body.workspace) {
      const merged = await merge(staged.body.workspace)
      expect(merged.status, await merged.clone().text()).toBe(200)
    }
  }
  /** A workspace with a page renamed, or its blurb changed, in it, left open. */
  const editIn = async (key: string, edit: { name?: string; blurb?: string }) => {
    const opened = await send('POST', WORKSPACES, { name: `Editing ${key}` })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const workspace = ((await opened.json()) as { key: string }).key
    const at = { 'crombolo-workspace': workspace }
    const read = (await (await send('GET', `${V1}/document/${key}`, undefined, at)).json()) as {
      values: Array<{
        alias: string
        culture: string | null
        segment: string | null
        value: unknown
      }>
      variants: { name: string }[]
    }
    const saved = await send(
      'PUT',
      `${V1}/document/${key}`,
      {
        template: null,
        values: read.values.map((v) => ({
          alias: v.alias,
          culture: v.culture,
          segment: v.segment,
          value: v.alias === 'blurb' && edit.blurb !== undefined ? edit.blurb : v.value,
        })),
        variants: read.variants.map((v) => ({
          culture: null,
          segment: null,
          name: edit.name ?? v.name,
        })),
      },
      at,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    return workspace
  }
  /** A page renamed in a workspace that is merged: the change it makes. */
  const rename = async (key: string, name: string) => {
    const workspace = await editIn(key, { name })
    const merged = await merge(workspace)
    expect(merged.status, await merged.clone().text()).toBe(200)
    return newest()
  }
  const nameOf = async (key: string) =>
    (await (await documents(db)).byKey(key))?.variants[0]?.name ?? null
  const blurbOf = async (key: string) =>
    (await (await documents(db)).byKey(key))?.values.find((v) => v.alias === 'blurb')?.value ?? null
  const openWorkspaces = async () =>
    ((await (await send('GET', WORKSPACES)).json()) as { items: unknown[] }).items.length
  /** The extension's name, as this site records it. */
  const shop = async () =>
    ((await new ExtensionItemRepository(db).of('acme-shop'))[0]?.extensionName ?? '') as string
  return {
    h,
    db,
    install,
    remove,
    send,
    newest,
    put,
    merge,
    stageAndMerge,
    editIn,
    rename,
    nameOf,
    blurbOf,
    openWorkspaces,
    shop,
  }
}

/** A second site beside the first: on Postgres, on a database of its own. */
async function siteBeside() {
  return dialectUnderTest === 'postgres' ? postgresBeside() : site()
}

/** The second site on a database of its own beside the run's, on the same Postgres server. */
async function postgresBeside() {
  const url = new URL(Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL ?? '')
  const beside = `${url.pathname.slice(1)}_beside`
  const admin = new Bun.SQL({ url: url.toString(), max: 1 })
  try {
    const found = await admin.unsafe(`SELECT 1 FROM pg_database WHERE datname = '${beside}'`)
    if (found.length === 0) await admin.unsafe(`CREATE DATABASE "${beside}"`)
  } finally {
    await admin.close()
  }
  if (!besides.includes(url.toString())) besides.push(url.toString())
  const was = Bun.env.CROMBOLO_POSTGRES_URL
  Bun.env.CROMBOLO_POSTGRES_URL = Object.assign(new URL(url), { pathname: `/${beside}` }).toString()
  try {
    return await site()
  } finally {
    if (was === undefined) delete Bun.env.CROMBOLO_POSTGRES_URL
    else Bun.env.CROMBOLO_POSTGRES_URL = was
  }
}

describe(`a change to an extension's items and its version (${dialectUnderTest}, story 462)`, () => {
  test('names each extension at the version installed; one touching none names none; an older bundle is taken as touching none', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    const name = await a.shop()
    expect(carried(installed).extensions).toEqual([{ id: 'acme-shop', name, version: '1.0.0' }])
    const edited = await a.rename(WIDGET, 'Widget, renamed')
    expect(carried(edited).extensions).toEqual([{ id: 'acme-shop', name, version: '1.0.0' }])
    const home = await a.rename(HOME, 'Home, renamed')
    expect(carried(home).extensions).toEqual([])

    const b = await siteBeside()
    await b.install(V1_PACKAGE())
    await b.stageAndMerge(installed)
    // Naming none, though it touches an item the extension here owns: refused.
    const none = await b.put(repacked({ ...carried(edited), extensions: [] }), '?stage=true')
    expect(none.status).toBe(409)
    expect(none.body.conflicts?.map((c) => c.says).join('\n')).toContain(
      `"Widget, renamed" belongs to the extension ${name} here, but not where the change was made`,
    )
    // Written before 0.86.0, it names nothing at all, and goes as one touching none.
    const { extensions: _, ...older } = carried(edited)
    await b.stageAndMerge(repacked(older as ChangeBundle))
    expect(await b.nameOf(WIDGET)).toBe('Widget, renamed')
  }, 240_000)

  test('staged on an older version it waits, Apply refuses with the same words, and the upgrade releases it', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    await a.install(V2_PACKAGE())
    const name = await a.shop()
    const edited = await a.rename(WIDGET, 'Widget, renamed')
    expect(carried(edited).extensions).toEqual([{ id: 'acme-shop', name, version: '2.0.0' }])

    const b = await siteBeside()
    await b.install(V1_PACKAGE())
    await b.stageAndMerge(installed)
    const words = `Made with ${name} 2.0.0; this site has 1.0.0. Upgrade ${name} to apply it.`

    // The check says it would wait.
    const checked = await b.put(edited, '?check=true')
    expect(checked.status, JSON.stringify(checked.body)).toBe(200)
    expect(checked.body.waiting?.map((w) => w.says)).toEqual([words])

    // A one-step apply is refused with the same words, and changes nothing.
    const workspacesBefore = await b.openWorkspaces()
    const once = await b.put(edited)
    expect(once.status).toBe(409)
    expect(once.body.conflicts?.map((c) => c.says)).toEqual([words])
    expect(await b.nameOf(WIDGET)).toBe('Widget')
    expect(await b.openWorkspaces()).toBe(workspacesBefore)

    // Staged, it waits.
    const staged = await b.put(edited, '?stage=true')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.waiting?.map((w) => w.says)).toEqual([words])
    const workspace = staged.body.workspace as string
    const view = (await (await b.send('GET', `${WORKSPACES}/${workspace}/publish`)).json()) as {
      waiting?: string[]
    }
    expect(view.waiting).toEqual([words])
    const refused = await b.merge(workspace)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { blockers: string[] }).blockers).toEqual([words])
    expect(await b.nameOf(WIDGET)).toBe('Widget')

    // Upgraded, Apply goes through with nothing sent again.
    await b.install(V2_PACKAGE())
    const released = (await (await b.send('GET', `${WORKSPACES}/${workspace}/publish`)).json()) as {
      waiting?: string[]
    }
    expect(released.waiting).toBeUndefined()
    const applied = await b.merge(workspace)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await b.nameOf(WIDGET)).toBe('Widget, renamed')
    expect(await b.blurbOf(WIDGET)).toBe('A widget, version 2')
  }, 240_000)

  test('onto a newer version, or a site without the extension, it is refused before anything is staged', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    const name = await a.shop()
    const edited = await a.rename(WIDGET, 'Widget, renamed')

    const b = await siteBeside()
    await b.install(V1_PACKAGE())
    await b.stageAndMerge(installed)
    await b.install(V2_PACKAGE())
    const before = await b.openWorkspaces()
    const newer = `Made with ${name} 1.0.0; this site has 2.0.0, which is newer`
    for (const query of ['?stage=true', '?check=true', '']) {
      const refused = await b.put(edited, query)
      expect(refused.status, query).toBe(409)
      expect(refused.body.conflicts?.map((c) => c.says).join('\n'), query).toContain(newer)
    }
    expect(await b.openWorkspaces()).toBe(before)

    await b.remove()
    const missing = await b.put(edited, '?stage=true')
    expect(missing.status).toBe(409)
    expect(missing.body.refused).toBe(true)
    expect(missing.body.conflicts?.map((c) => c.says).join('\n')).toContain(
      `Made with ${name} 1.0.0, which is not installed here`,
    )
    expect(await b.openWorkspaces()).toBe(before)
    expect(await b.nameOf(WIDGET)).toBe('Widget')
  }, 240_000)

  test("a change made where an item is not an extension's is refused where it is", async () => {
    const a = await site()
    const pageType = (await new ContentTypeRepository(a.db).byAlias('contentPage'))?.key as string
    await (await documents(a.db)).createAndPublish(draft(WIDGET, pageType, HOME, 'Widget'), null)
    const edited = await a.rename(WIDGET, 'Widget, renamed')
    expect(carried(edited).extensions).toEqual([])

    const b = await siteBeside()
    await b.install(V1_PACKAGE())
    const name = await b.shop()
    const refused = await b.put(edited, '?stage=true')
    expect(refused.status).toBe(409)
    expect(refused.body.refused).toBe(true)
    expect(refused.body.conflicts?.map((c) => c.says).join('\n')).toContain(
      `"Widget, renamed" belongs to the extension ${name} here, but not where the change was made`,
    )
    expect(await b.nameOf(WIDGET)).toBe('Widget')
  }, 240_000)

  test('a workspace based before an upgrade settles each extension item it changed at its merge', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const name = await a.shop()
    const accepted = await a.editIn(WIDGET, { name: 'Widget, renamed' })
    const answered = await a.editIn(WIDGET, { blurb: 'A widget, edited' })
    await a.install(V2_PACKAGE())
    const says = `"Widget, renamed": made with ${name} 1.0.0; ${name} 2.0.0 is installed now.`
    const findings = async (workspace: string) =>
      (
        (await (await a.send('GET', `${WORKSPACES}/${workspace}/publish`)).json()) as {
          findings: Array<{ id: string; says: string }>
        }
      ).findings

    // Its conflict with the upgrade answered, the page is based on what is installed now.
    expect((await findings(answered)).map((f) => f.id)).toContain(`extension-upgraded:${WIDGET}`)
    const plan = (await (await a.send('GET', `${WORKSPACES}/${answered}/publish`)).json()) as {
      conflicts: Array<{ key: string; field: string }>
    }
    const settled = await a.send('POST', `${WORKSPACES}/${answered}/conflicts`, {
      page: WIDGET,
      answers: Object.fromEntries(plan.conflicts.map((c) => [c.field, 'mine'])),
    })
    expect(settled.status, await settled.clone().text()).toBe(200)
    expect((await findings(answered)).map((f) => f.id)).not.toContain(
      `extension-upgraded:${WIDGET}`,
    )
    const merged2 = await a.merge(answered)
    expect(merged2.status, await merged2.clone().text()).toBe(200)
    expect(await a.blurbOf(WIDGET)).toBe('A widget, edited')

    // Accepted, it merges as it is, and the change names the version installed now.
    const found = (await findings(accepted)).find((f) => f.id === `extension-upgraded:${WIDGET}`)
    expect(found?.says).toStartWith(says)
    const refused = await a.merge(accepted)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { blockers: string[] }).blockers.join('\n')).toContain(says)
    const merged = await a.merge(accepted, ['extension-upgraded'])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(carried(await a.newest()).extensions).toEqual([
      { id: 'acme-shop', name, version: '2.0.0' },
    ])
    expect(await a.nameOf(WIDGET)).toBe('Widget, renamed')
    expect(await a.blurbOf(WIDGET)).toBe('A widget, edited')
  }, 240_000)

  test('a type a workspace changed before an upgrade is settled by updating it from Main', async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const name = await a.shop()
    const opened = await a.send('POST', WORKSPACES, { name: 'Renaming a type' })
    const key = ((await opened.json()) as { key: string }).key
    const id = (await new WorkspaceRepository(a.db).byKey(key))?.id as number
    const files = new WorkspaceFileRepository(a.db)
    const [path, text] = [...(await files.files(id, 'components/'))].find(([, t]) =>
      t.includes('export const product = pageType('),
    ) as [string, string]
    await files.write(id, path, text.replace("name: 'Product'", "name: 'Product item'"), 'safe')
    await a.install(V2_PACKAGE())
    const product = (await new ContentTypeRepository(a.db).byAlias('product'))?.key as string
    const findings = async () =>
      (
        (await (await a.send('GET', `${WORKSPACES}/${key}/publish`)).json()) as {
          findings: Array<{ id: string; says: string }>
        }
      ).findings
    const found = (await findings()).find((f) => f.id === `extension-upgraded:${product}`)
    expect(found?.says).toStartWith(
      `The type "product": made with ${name} 1.0.0; ${name} 2.0.0 is installed now. Update the workspace from Main`,
    )
    const updated = await a.send('POST', `${WORKSPACES}/${key}/update`, {})
    expect(updated.status, await updated.clone().text()).toBe(200)
    expect((await findings()).map((f) => f.id)).not.toContain(`extension-upgraded:${product}`)
  }, 240_000)

  test("an upgrade's own change waits on a site not yet upgraded, and is held once it upgrades", async () => {
    const a = await site()
    await a.install(V1_PACKAGE())
    const installed = await a.newest()
    await a.install(V2_PACKAGE())
    const upgraded = await a.newest()
    const name = await a.shop()
    expect(carried(upgraded).extensions).toEqual([{ id: 'acme-shop', name, version: '2.0.0' }])

    const b = await siteBeside()
    await b.install(V1_PACKAGE())
    await b.stageAndMerge(installed)
    const staged = await b.put(upgraded, '?stage=true')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.waiting?.map((w) => w.says)).toEqual([
      `Made with ${name} 2.0.0; this site has 1.0.0. Upgrade ${name} to apply it.`,
    ])
    const workspace = staged.body.workspace as string
    expect((await b.merge(workspace)).status).toBe(409)
    expect(await b.blurbOf(WIDGET)).toBe('A widget')

    await b.install(V2_PACKAGE())
    const applied = await b.merge(workspace)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await b.blurbOf(WIDGET)).toBe('A widget, version 2')
    const product = await new ContentTypeRepository(b.db).byAlias('product')
    expect((product?.properties ?? []).map((p) => p.alias)).toContain('price')
    // Applied with the upgrade's items as they were here already, and held as applied.
    const again = await b.put(upgraded, '?stage=true')
    expect(again.body.skipped).toEqual([carried(upgraded).key])
  }, 240_000)
})
