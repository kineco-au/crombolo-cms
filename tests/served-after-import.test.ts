/**
 * Story 685: the site files an import deploys are its change's. An editing copy reports
 * each change it applies to its served copy; a whole-site import that changes a page type,
 * then a restart on the new code, leaves the type served once the import's change is.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport, importStager } from '@crombolo/cli'
import { ChangeRepository, ContentTypeRepository, WORKSPACE_MERGED_KIND } from '@crombolo/data'
import { exportSite, OUTSIDE_CHANGE_NAME } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  signedInServer,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000685'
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
})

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
  const key = created.headers.get('umb-generated-resource') as string
  return { h, root, key }
}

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

/** What the `Crombolo.WorkspacePublished` a publish raised said it needs. */
async function publishNeeds(h: Harness, page: string) {
  const events = () =>
    h.server.db.q
      .selectFrom('content_event')
      .select(['id', 'facts'])
      .where('kind', '=', WORKSPACE_MERGED_KIND)
      .execute()
  const before = new Set((await events()).map((e) => e.id))
  const read = await h.json<{ values: unknown[] }>(`${V1}/document/${page}`)
  const published = await h.put(`${V1}/document/${page}`, {
    values: read.values,
    variants: [{ culture: null, segment: null, name: `Home ${crypto.randomUUID()}` }],
  })
  expect(published.status, await published.clone().text()).toBe(200)
  const fresh = (await events()).filter((e) => !before.has(e.id))
  expect(fresh).toHaveLength(1)
  const facts = JSON.parse(String(fresh[0]?.facts)) as {
    webhook: { change: { needs: Array<{ key: string; name: string }> } }
  }
  return facts.webhook.change.needs
}

/** The change a published page's event names as needed but not served. */
const names = (needs: Array<{ name: string }>) => needs.map((n) => n.name)

describe(`files an import deploys are its change's (story 685, ${dialectUnderTest})`, () => {
  test('restarted on the code an import brought, its page type is served once the import is', async () => {
    const making = await site('making', `${TITLE}, ${SUMMARY}`)
    const out = join(temp('bundle'), 'site.tgz')
    await exportSite(making.h.server.db, making.h.server.config, { out })
    const code = readFileSync(join(making.root, TYPE_FILE), 'utf8')
    await close(making.h)

    const editing = await site('editing', TITLE)
    await giveAdminsInstallCode(editing.h)
    await publishNeeds(editing.h, editing.key)
    const before = (await new ChangeRepository(editing.h.server.db).list(0, 1)).items[0]
    await report(editing.h, before?.key as string)
    const imported = await contentImport(editing.h.server.config, {
      stage: importStager(editing.h.server.config, { server: editing.h.server, publishes: true })
        .stage,
      bundle: out,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
    })
    expect(imported.problems).toEqual([])
    // The import's code lands as a deploy writes it, and is live after the restart.
    writeFileSync(join(editing.root, TYPE_FILE), code)
    await close(editing.h)

    const restarted = await boot(editing.root)
    const changes = new ChangeRepository(restarted.server.db)
    expect((await changes.list(0, 50)).items.map((c) => c.kind)).not.toContain('outside')
    const run = await changes.byId(imported.staged?.publishedToMain?.changeId as string)
    expect((await changes.itemsOf(run?.id as string)).map((i) => i.path)).toContain(TYPE_FILE)
    expect((await publishNeeds(restarted, editing.key)).map((n) => n.key)).toEqual([
      run?.key as string,
    ])

    await report(restarted, run?.key as string)
    const needs = await publishNeeds(restarted, editing.key)
    expect(names(needs)).not.toContain(OUTSIDE_CHANGE_NAME)
    expect(needs).toEqual([])
  }, 60_000)

  test('an edit outside the back office, with no import pending, is still its own change, held back', async () => {
    const editing = await site('editing', TITLE)
    await publishNeeds(editing.h, editing.key)
    const before = (await new ChangeRepository(editing.h.server.db).list(0, 1)).items[0]
    await report(editing.h, before?.key as string)
    writeFileSync(join(editing.root, TYPE_FILE), pageType(`${TITLE}, ${SUMMARY}`))
    await close(editing.h)

    const restarted = await boot(editing.root)
    const [latest] = (await new ChangeRepository(restarted.server.db).list(0, 1)).items
    expect(latest).toMatchObject({ kind: 'outside', name: OUTSIDE_CHANGE_NAME })
    expect(names(await publishNeeds(restarted, editing.key))).toEqual([OUTSIDE_CHANGE_NAME])
  }, 60_000)

  test('the start-up after an import ends its wait: a later edit outside is its own change', async () => {
    const making = await site('making', TITLE)
    const out = join(temp('bundle'), 'site.tgz')
    await exportSite(making.h.server.db, making.h.server.config, { out })
    await close(making.h)

    const editing = await site('editing', TITLE)
    const imported = await contentImport(editing.h.server.config, {
      stage: importStager(editing.h.server.config, { server: editing.h.server, publishes: true })
        .stage,
      bundle: out,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
    })
    expect(imported.problems).toEqual([])
    await close(editing.h)
    await close(await boot(editing.root))

    writeFileSync(join(editing.root, TYPE_FILE), pageType(`${TITLE}, ${SUMMARY}`))
    const restarted = await boot(editing.root)
    const [latest] = (await new ChangeRepository(restarted.server.db).list(0, 1)).items
    expect(latest).toMatchObject({ kind: 'outside', name: OUTSIDE_CHANGE_NAME })
  }, 60_000)
})
