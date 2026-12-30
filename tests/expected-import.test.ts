/**
 * Story 690: a deploy that restarts onto a bundle's files before importing it declares the
 * import first, `PUT changes/expected`, so the restart files what it finds into the run the
 * import then fills, and reporting the import's change served covers its page type. Story
 * 685's order, import then restart, is `served-after-import.test.ts`.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import { ChangeRepository, ContentTypeRepository } from '@crombolo/data'
import {
  exportSite,
  extractTarball,
  OUTSIDE_CHANGE_NAME,
  REMOTE_API_PATH,
  readBundle,
} from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000690'
const SERVED = `${BACKOFFICE}/crombolo/api/changes/served`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const pageType = (
  properties: string,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { ${properties} },
})
`
const TYPE_FILE = 'components/content-types/contentPage.type.ts'
const TITLE = `title: { type: textstring, name: 'Title' }`
const SUMMARY = `summary: { type: textstring, name: 'Summary' }`

const configOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  stylesheetsDir: join(root, 'css'),
  scriptsDir: join(root, 'scripts'),
  mediaDir: join(root, 'media'),
  sqliteFile: join(root, 'site.sqlite'),
  schemaWritable: true,
  workspaces: true,
  remote: {
    enabled: true,
    environment: 'production',
    protected: false,
    approvals: false,
    maxUploadBytes: 16 * 1024 ** 2,
    access: 'all' as const,
  },
})

/** A server on `root`: a site's first start has a database of its own, a restart keeps it. */
async function boot(root: string, keepDatabase = true): Promise<Harness> {
  const h = await signedInServer({ eachPublished: true, config: configOf(root), keepDatabase })
  open.push(h)
  return h
}

async function close(h: Harness): Promise<void> {
  open.splice(open.indexOf(h), 1)
  await h.db.close()
}

/** A site whose one page type has the given properties, and a published page of it. */
async function site(name: string, properties: string) {
  const root = temp(name)
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'css/site.css': 'body { color: red }\n',
    [TYPE_FILE]: pageType(properties),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await boot(root, false)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const created = await h.post(`${V1}/document`, {
    id: HOME,
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  return { h, root, key: created.headers.get('umb-generated-resource') as string }
}

/** A making copy's whole site, its type with a summary, and that type's file. */
async function bundleFrom(properties = `${TITLE}, ${SUMMARY}`) {
  const making = await site('making', properties)
  const out = join(temp('bundle'), 'site.tgz')
  await exportSite(making.h.server.db, making.h.server.config, { out })
  const code = readFileSync(join(making.root, TYPE_FILE), 'utf8')
  await close(making.h)
  const unpacked = temp('unpacked')
  await extractTarball(out, unpacked)
  return { out, code, id: readBundle(unpacked, unpacked).set.manifest.id }
}

const remote = (h: Harness, method: string, path: string, body?: unknown, as = h) =>
  h.server.fetch(
    new Request(`http://localhost${REMOTE_API_PATH}/environments/production/${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: as.cookie() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )

const expectImport = async (h: Harness, bundle: string) => {
  const answered = await remote(h, 'PUT', 'changes/expected', { bundle })
  expect(answered.status, await answered.clone().text()).toBe(200)
  return (await answered.json()) as { id: string; bundle: string }
}

const report = async (h: Harness, key: string) => {
  const response = await h.server.fetch(
    new Request(`http://localhost${SERVED}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await h.bearer()}` },
      body: JSON.stringify({ key }),
    }),
  )
  expect(response.status, await response.clone().text()).toBe(200)
}

/** What the `Crombolo.ChangePublished` a publish raised said it needs. */
async function publishNeeds(h: Harness, page: string) {
  const events = () =>
    h.server.db.q
      .selectFrom('content_event')
      .select(['id', 'facts'])
      .where('kind', '=', 'change-published')
      .execute()
  const before = new Set((await events()).map((e) => e.id))
  const published = await h.put(`${V1}/document/${page}/publish`, { publishSchedules: [] })
  expect(published.status, await published.clone().text()).toBe(200)
  const fresh = (await events()).filter((e) => !before.has(e.id))
  expect(fresh).toHaveLength(1)
  const facts = JSON.parse(String(fresh[0]?.facts)) as {
    webhook: { change: { needs: Array<{ key: string; name: string }> } }
  }
  return facts.webhook.change.needs
}

const names = (needs: Array<{ name: string }>) => needs.map((n) => n.name)

/** The editing copy, its page published and the change before reported served. */
async function editingCopy() {
  const editing = await site('editing', TITLE)
  await publishNeeds(editing.h, editing.key)
  const before = (await new ChangeRepository(editing.h.server.db).list(0, 1)).items[0]
  await report(editing.h, before?.key as string)
  return editing
}

const importInto = async (h: Harness, bundle: string) => {
  const imported = await contentImport(h.server.config, {
    bundle,
    withoutSchema: true,
    withoutFiles: true,
    backupTaken: true,
  })
  expect(imported.problems).toEqual([])
  return imported
}

describe(`an import declared before the restart (story 690, ${dialectUnderTest})`, () => {
  test('files placed, the import expected, a restart, the import: its change covers the type', async () => {
    aboutMain('1119')
    const bundle = await bundleFrom()
    const editing = await editingCopy()

    writeFileSync(join(editing.root, TYPE_FILE), bundle.code)
    const expected = await expectImport(editing.h, bundle.id)
    expect(expected.bundle).toBe(bundle.id)
    await close(editing.h)

    const restarted = await boot(editing.root)
    const changes = new ChangeRepository(restarted.server.db)
    const listed = (await changes.list(0, 50)).items
    expect(listed.map((c) => c.kind)).not.toContain('outside')
    expect(listed.find((c) => c.id === expected.id)).toMatchObject({
      kind: 'bundle',
      key: bundle.id,
      status: 'expected',
    })
    expect((await changes.itemsOf(expected.id)).map((i) => i.path)).toContain(TYPE_FILE)

    const imported = await importInto(restarted, bundle.out)
    expect(imported.runId).toBe(expected.id)
    const run = await changes.byId(expected.id)
    expect(run).toMatchObject({ kind: 'bundle', key: bundle.id, status: 'applied' })
    expect((await changes.list(0, 50)).items.filter((c) => c.status === 'expected')).toEqual([])
    expect((await publishNeeds(restarted, editing.key)).map((n) => n.key)).toEqual([bundle.id])

    await report(restarted, bundle.id)
    const needs = await publishNeeds(restarted, editing.key)
    expect(names(needs)).not.toContain(OUTSIDE_CHANGE_NAME)
    expect(needs).toEqual([])
  }, 90_000)

  test('expected and never imported, it stays through restarts; cancelled, its files are outside', async () => {
    aboutMain('1119')
    const bundle = await bundleFrom()
    const editing = await editingCopy()
    writeFileSync(join(editing.root, TYPE_FILE), bundle.code)
    const expected = await expectImport(editing.h, bundle.id)
    await close(editing.h)
    await close(await boot(editing.root))

    const restarted = await boot(editing.root)
    const changes = new ChangeRepository(restarted.server.db)
    expect((await changes.byId(expected.id))?.status).toBe('expected')
    expect((await changes.itemsOf(expected.id)).map((i) => i.path)).toEqual([TYPE_FILE])

    const cancelled = await remote(restarted, 'DELETE', 'changes/expected')
    expect(await cancelled.json()).toEqual({ cancelled: expected.id })
    expect(await changes.byId(expected.id)).toMatchObject({
      kind: 'outside',
      name: OUTSIDE_CHANGE_NAME,
      status: 'applied',
    })
    expect(names(await publishNeeds(restarted, editing.key))).toEqual([OUTSIDE_CHANGE_NAME])
    expect(await (await remote(restarted, 'DELETE', 'changes/expected')).json()).toEqual({
      cancelled: null,
    })
  }, 90_000)

  test('the next import of another bundle ends the wait; one holding nothing is gone', async () => {
    aboutMain('1119')
    const bundle = await bundleFrom(TITLE)
    const editing = await editingCopy()
    const first = await expectImport(editing.h, 'a-bundle-never-imported')
    expect((await expectImport(editing.h, 'a-bundle-never-imported')).id).toBe(first.id)
    const changes = new ChangeRepository(editing.h.server.db)

    const second = await expectImport(editing.h, 'another-bundle')
    expect(await changes.byId(first.id)).toBeUndefined()
    const imported = await importInto(editing.h, bundle.out)
    expect(imported.runId).not.toBe(second.id)
    expect(await changes.byId(second.id)).toBeUndefined()
    expect(await changes.expected()).toBeUndefined()
  }, 90_000)

  test('only one who may change the structure declares an import; a bundle is named', async () => {
    const editing = await site('editing', TITLE)
    const writer = await signInAsGroup(editing.h, 'writer')
    const refused = await remote(editing.h, 'PUT', 'changes/expected', { bundle: 'x' }, writer)
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { title: string }).title).toBe(
      'You may not declare an import here',
    )
    expect((await remote(editing.h, 'DELETE', 'changes/expected', undefined, writer)).status).toBe(
      403,
    )
    const unnamed = await remote(editing.h, 'PUT', 'changes/expected', {})
    expect(unnamed.status).toBe(400)
    expect(await new ChangeRepository(editing.h.server.db).expected()).toBeUndefined()
  }, 60_000)
})
