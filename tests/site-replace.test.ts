/**
 * Story 105: replacing a site with a whole-site file, all or nothing, and the
 * round trip with 104 — a site exported, started elsewhere, exported again,
 * comes out the same.
 *
 * Each site is exported to a file before the next one boots: on Postgres the
 * next harness resets the database, so the file is the only thing that crosses.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { contentImport, importStager, revertSections, siteReplaceCheck } from '@crombolo/cli'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  asMainWriter,
  ChangeRepository,
  ContentTypeRepository,
  currentSchemaState,
  DictionaryRepository,
  DocumentRepository,
  DomainRepository,
  Locks,
  locksHeld,
  MemberRepository,
  NodeRepository,
  ObjectTypes,
  PublicAccessRepository,
  TransferRunRepository,
  updateSchemaStateHash,
} from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  type CromboloConfig,
  exportSite,
  extractTarball,
  fileSystemMediaStore,
  installBundleContent,
  mediaStoreFor,
  schemaStoreOver,
  syncSchemaDirectory,
  useSchemaStore,
} from '@crombolo/server'
import {
  checkRevert,
  exportBundle,
  importBundle,
  loadBundle,
  type RevertOptions,
  revertRun,
} from '@crombolo/transfer'
import { askOfRevert } from '../packages/server/src/bundle-install.ts'
import { unpackChange } from '../packages/server/src/remote-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  signedInServer,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'
import { typesSavedAt } from './support/types-meanwhile.ts'

/** Reverts as its callers do: what is asked first, the content, then the files and types (story 1041). */
async function revertWhole(
  db: Harness['server']['db'],
  config: CromboloConfig,
  runId: string,
  options: RevertOptions = {},
) {
  const answer = { resolveAll: options.resolveAll }
  const asked = await askOfRevert(db, config, runId, answer)
  const done = await revertRun(db, runId, { nodeId: 'test', ...options, ...asked })
  const sections = done.runId
    ? await revertSections(db, config, runId, done.runId, answer)
    : undefined
  return { ...done, sections }
}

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
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const type = (
  alias: string,
  name: string,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

/** What an import that replaces nothing is given: the workspace it goes into. */
const staging = ({ h, config }: { h: Harness; config: CromboloConfig }) =>
  importStager(config, { server: h.server }).stage

/** A site with one type, its component, a stylesheet, and the given pages. */
async function site(options: {
  types: string[]
  css: string
  pages: string[]
  title?: string
  version?: string
  /** Not watching its files, for a test that changes them itself: a sync of its own could come first. */
  unwatched?: boolean
}) {
  const root = temp('site')
  for (const dir of ['components/content-types', 'css', 'scripts', 'media'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': schemaTs(options.version),
    [`css/${options.css}`]: 'body { color: red }\n',
  })
  for (const alias of options.types)
    writeFiles(root, {
      [`components/content-types/${alias}.type.ts`]: type(alias, alias),
      [`components/content-types/${alias}.tsx`]: 'export default () => <main />\n',
    })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      mediaDir: join(root, 'media'),
      // A file of its own, so the commands' own connection opens the same database.
      sqliteFile: join(root, 'site.sqlite'),
      ...(options.unwatched ? { development: false } : {}),
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias(options.types[0] as string))
    ?.key as string
  const keys: string[] = []
  for (const name of options.pages) {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        { alias: 'title', culture: null, segment: null, value: options.title ?? `${name} title` },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
      200,
    )
    keys.push(key)
  }
  return { h, root, config: h.server.config, keys }
}

async function addPhoto(h: Harness): Promise<void> {
  const upload = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', upload)
  form.set('File', new File([new Uint8Array([9, 8, 7, 6])], 'photo.png'))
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
}

/** Exports a site and closes it, so the next one can boot on the same database. */
async function exportAndClose(
  h: Harness,
  options: Partial<Parameters<typeof exportSite>[2]> = {},
): Promise<string> {
  const out = join(temp('file'), 'site.tgz')
  await exportSite(h.server.db, h.server.config, { out, ...options })
  await h.db.close()
  open.splice(open.indexOf(h), 1)
  return out
}

const live = async (_config: CromboloConfig, db: Harness['server']['db']) =>
  (
    await db.query<{ text: string }>(
      'SELECT text FROM node WHERE node_object_type = ? AND trashed = ? ORDER BY text',
      [ObjectTypes.Document, db.dialect.boolValue(false)],
    )
  ).map((row) => String(row.text))

describe(`replacing a site (${dialectUnderTest})`, () => {
  test('without a mode, says what would go and changes nothing', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    const { summary } = await siteReplaceCheck(b.config, { bundle: file, replace: 'replace' })
    expect(summary.leaving).toEqual({ document: 1 })
    expect(summary.filesRemoved.map((path) => path.split('/').slice(-2).join('/')).sort()).toEqual([
      'content-types/article.tsx',
      'content-types/article.type.ts',
      'css/other.css',
    ])
    expect(await live(b.config, b.h.server.db)).toEqual(['Old news'])
  }, 10_000)

  test('--replace makes the site the file’s, recycling what it lacks, and reverts', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    await addPhoto(a.h)
    await a.h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    const file = await exportAndClose(a.h)

    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    await b.h.post(`${V1}/dictionary`, {
      name: 'Farewell',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Bye' }],
    })
    const result = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    expect(result.runId).toBeDefined()
    const db = b.h.server.db
    // Story 383: over a site that held pages, the change replaces everything.
    expect((await new ChangeRepository(db).byId(result.runId as string))?.kind).toBe('replace')

    expect(await live(b.config, db)).toEqual(['About', 'Home'])
    const published = await db.query<{ published: unknown }>(
      'SELECT d.published FROM document d JOIN node n ON n.id = d.node_id WHERE n.trashed = ? AND n.node_object_type = ?',
      [db.dialect.boolValue(false), ObjectTypes.Document],
    )
    expect(published.map((row) => Boolean(row.published))).toEqual([true, true])
    // The page that was here is in the recycle bin, not gone.
    const trashed = await db.query<{ text: string }>(
      'SELECT text FROM node WHERE trashed = ? AND node_object_type = ?',
      [db.dialect.boolValue(true), ObjectTypes.Document],
    )
    expect(trashed.map((row) => String(row.text))).toEqual(['Old news'])

    expect(existsSync(join(b.root, 'css', 'site.css'))).toBe(true)
    expect(existsSync(join(b.root, 'css', 'other.css'))).toBe(false)
    expect(existsSync(join(b.root, 'components', 'content-types', 'article.type.ts'))).toBe(false)
    expect(existsSync(join(b.root, 'components', 'content-types', 'contentPage.tsx'))).toBe(true)
    expect(await new ContentTypeRepository(db).byAlias('contentPage')).toBeDefined()
    const dictionary = (await new DictionaryRepository(db).all()).map((item) => item.name)
    expect(dictionary).toEqual(['Greeting'])
    const store = await mediaStoreFor(b.config)
    expect((await store.list('')).some((key) => key.endsWith('photo.png'))).toBe(true)

    // Reverted: the content, the files and the dictionary are what they were.
    const reverted = await revertWhole(db, b.config, result.runId as string, {
      resolveAll: 'discard',
    })
    expect(reverted.runId).toBeDefined()
    expect(reverted.sections?.dictionary).toBe(true)
    expect(await live(b.config, db)).toEqual(['Old news'])
    expect(existsSync(join(b.root, 'css', 'other.css'))).toBe(true)
    expect(existsSync(join(b.root, 'css', 'site.css'))).toBe(false)
    expect(existsSync(join(b.root, 'components', 'content-types', 'article.type.ts'))).toBe(true)
    expect((await new DictionaryRepository(db).all()).map((item) => item.name)).toEqual([
      'Farewell',
    ])
  }, 10_000)

  test('reverted, put back and reverted again, it is each time the one site or the other whole (story 957)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    await addPhoto(a.h)
    await a.h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    const file = await exportAndClose(a.h)
    // A page of the same name, so that the one there first could keep it from the other.
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Home', 'Old news'] })
    await b.h.post(`${V1}/dictionary`, {
      name: 'Farewell',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Bye' }],
    })
    const db = b.h.server.db
    const filesIn = (dir: string) =>
      readdirSync(join(b.root, dir), { recursive: true }).map(String).toSorted()
    const whole = async () => {
      const nodes = await db.q
        .selectFrom('node as n')
        .innerJoin('document as d', 'd.node_id', 'n.id')
        .leftJoin('node as p', 'p.id', 'n.parent_id')
        .select(['n.unique_id', 'n.text', 'n.trashed', 'n.sort_order', 'd.published'])
        .select('p.unique_id as parent')
        .where('n.workspace_id', 'is', null)
        .orderBy('n.unique_id')
        .execute()
      const pages = new DocumentRepository(db, { nodeState: b.h.server.schema.nodeState })
      return {
        tree: nodes
          .filter((n) => !n.trashed)
          .map((n) => [n.unique_id, n.text, n.parent, Boolean(n.published)]),
        bin: nodes.filter((n) => n.trashed).map((n) => [n.unique_id, n.text]),
        served: (await pages.loadPublished())
          .map((one) => [one.key, one.name, one.values.map((v) => v.value)])
          .toSorted(),
        files: ['schema', 'components', 'css'].flatMap(filesIn),
        types: (await new ContentTypeRepository(db).all()).map((type) => type.alias).toSorted(),
        dictionary: (await new DictionaryRepository(db).all()).map((item) => item.name),
      }
    }
    const before = await whole()
    const { runId, problems } = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(problems).toEqual([])
    const after = await whole()
    // What a replace brought waits in the bin, where there was nothing.
    const { bin: _, ...asBefore } = before
    let last = runId as string
    for (const back of [true, false, true, false]) {
      const { runId: done, check } = await revertWhole(db, b.config, last)
      expect(done, JSON.stringify(check.outstanding)).toBeDefined()
      last = done as string
      if (back) expect(await whole()).toMatchObject(asBefore)
      else expect(await whole()).toEqual(after)
      const runs = new TransferRunRepository(db)
      expect((await runs.lastStanding())?.id).toBe(back ? undefined : runId)
    }
  }, 30_000)

  test('a page it recycled comes back with its rule, though that was taken off in the bin (story 931)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(a.h)
    const b = await site({
      types: ['article'],
      css: 'other.css',
      pages: ['Old news', 'Sign in'],
    })
    const [news, login] = b.keys as [string, string]
    const access = new PublicAccessRepository(b.h.server.db)
    const rule = {
      loginNode: login,
      errorNode: login,
      memberGroups: ['Readers'],
      memberUserNames: [],
    }
    expect(await access.put(news, rule)).toBe(true)
    const { runId } = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    await access.remove(news)
    const reverted = await revertWhole(b.h.server.db, b.config, runId as string)
    expect(reverted).toMatchObject({ runId: expect.any(String), asDrafts: [] })
    expect(await access.ruleOf(news)).toEqual(rule)
  }, 10_000)

  test('what was live below a page it recycled is live again (story 934)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news', 'Older'] })
    const [news, older] = b.keys as [string, string]
    const db = b.h.server.db
    const pages = () => new DocumentRepository(db, { nodeState: b.h.server.schema.nodeState })
    expect(await pages().move(older, news)).toBe('moved')
    const served = async () => (await pages().loadPublished()).map(({ key }) => key).toSorted()
    const before = await served()
    expect(before).toContain(older)
    const { runId } = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    const reverted = await revertWhole(db, b.config, runId as string)
    expect(reverted).toMatchObject({ runId: expect.any(String), asDrafts: [] })
    expect((await served()).filter((key) => before.includes(key))).toEqual(before)
  }, 10_000)

  test('a page it recycled whose rule cannot be as it was comes back a draft, and is named (story 931)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news', 'Sign in'] })
    const [news, login] = b.keys as [string, string]
    const db = b.h.server.db
    const access = new PublicAccessRepository(db)
    await access.put(news, {
      loginNode: login,
      errorNode: login,
      memberGroups: ['Readers'],
      memberUserNames: [],
    })
    const { runId } = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    await access.remove(news)
    await new DocumentRepository(db).delete(login)
    const reverted = await revertWhole(db, b.config, runId as string, {
      resolveAll: 'discard',
      mayOpen: 'everyone',
    })
    expect(reverted.check.findings.filter(({ kind }) => kind === 'blocking')).toEqual([])
    expect(reverted.asDrafts).toEqual(['Old news'])
    const rows = await db.query<{ published: unknown }>(
      'SELECT d.published FROM document d JOIN node n ON n.id = d.node_id WHERE n.text = ?',
      ['Old news'],
    )
    expect(rows.map((row) => Boolean(row.published))).toEqual([false])
  }, 10_000)

  test('a file without a sensitive member field here is refused to someone outside Sensitive data (story 854)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    const db = b.h.server.db
    const members = new ContentTypeRepository(db, { kind: 'member' })
    const pages = await new ContentTypeRepository(db).byAlias('article')
    const [title] = pages?.properties ?? []
    if (!pages || !title) throw new Error('no type to copy')
    await members.save({
      ...pages,
      key: crypto.randomUUID(),
      alias: 'trader',
      name: 'Trader',
      containers: [],
      properties: [
        {
          ...title,
          key: crypto.randomUUID(),
          containerKey: null,
          alias: 'taxNumber',
          name: 'Tax number',
          isSensitive: true,
        },
      ],
    })
    const replaced = (groups: Array<{ alias: string }>) =>
      asMainWriter({ asked: { groups }, goesAhead: true, since: new Date() }, () =>
        contentImport(b.config, { bundle: file, replace: 'replace', backupTaken: true }),
      )
    const said = await replaced([{ alias: 'admin' }]).then(
      (result) => result.problems.join(' '),
      (error: Error) => error.message,
    )
    expect(said).toContain('Only the Sensitive data group can change or remove “Tax number”')
    expect(await live(b.config, db)).toEqual(['Old news'])
    expect((await members.byAlias('trader'))?.properties).toHaveLength(1)
    expect((await replaced([{ alias: 'sensitiveData' }])).problems).toEqual([])
    expect(await members.byAlias('trader')).toBeUndefined()
  }, 20_000)

  test("a replace leaves the site's webhooks as they were, and the file carries none (story 708)", async () => {
    const hook = (name: string) => ({
      name,
      url: `https://${name.toLowerCase()}.example/hook`,
      enabled: true,
      events: ['Crombolo.ContentPublish'],
      contentTypeKeys: [],
      headers: {},
    })
    const leftover = (name: string) =>
      `import { webhook } from '@crombolo/crombolo/schema'\n\nexport const ${name} = webhook({\n  url: 'https://${name}.example/hook',\n  events: ['Crombolo.ContentPublish'],\n})\n`
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    expect((await a.h.post(`${V1}/webhook`, hook('There'))).status).toBe(201)
    writeFiles(a.root, { 'schema/webhooks/there.ts': leftover('there') })
    const file = await exportAndClose(a.h)
    const unpacked = temp('unpacked')
    await extractTarball(file, unpacked)
    const carried = readdirSync(unpacked, { recursive: true }).map(String)
    expect(carried.filter((path) => path.replaceAll('\\', '/').includes('webhooks/'))).toEqual([])
    for (const path of carried) {
      const at = join(unpacked, path)
      if (statSync(at).isFile())
        expect(readFileSync(at, 'utf8'), path).not.toContain('there.example')
    }

    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    expect((await b.h.post(`${V1}/webhook`, hook('Here'))).status).toBe(201)
    writeFiles(b.root, { 'schema/webhooks/here.ts': leftover('here') })
    const result = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    const names = await b.h.json<{ items: Array<{ name: string }> }>(`${V1}/webhook?skip=0&take=10`)
    expect(names.items.map((w) => w.name)).toEqual(['Here'])
    expect(readdirSync(join(b.root, 'schema', 'webhooks'))).toEqual(['here.ts'])
  }, 10_000)

  test('a replace from the site’s own file keeps its empty folders’ .gitkeep files', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const keepers = ['scripts/.gitkeep', 'css/empty/.gitkeep', 'components/layouts/.gitkeep']
    writeFiles(a.root, Object.fromEntries(keepers.map((path) => [path, ''])))
    const out = join(temp('file'), 'site.tgz')
    await exportSite(a.h.server.db, a.config, { out })
    const { summary } = await siteReplaceCheck(a.config, { bundle: out, replace: 'replace' })
    expect(summary.filesRemoved).toEqual([])
    const result = await contentImport(a.config, {
      bundle: out,
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    for (const path of keepers) expect(existsSync(join(a.root, path)), path).toBe(true)
    expect(existsSync(join(a.root, 'css', 'site.css'))).toBe(true)
  }, 10_000)

  test('a page changed since the file was last imported is put back each time (story 613)', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const key = a.keys[0] as string
    const out = join(temp('file'), 'site.tgz')
    await exportSite(a.h.server.db, a.config, { out, drafts: true })
    const title = async () =>
      (
        (await (await a.h.call(`${V1}/document/${key}`)).json()) as {
          values: Array<{ alias: string; value: unknown }>
        }
      ).values.find((v) => v.alias === 'title')?.value
    for (const change of ['Closed', 'Closed again']) {
      const edited = await a.h.put(`${V1}/document/${key}`, {
        values: [{ alias: 'title', culture: null, segment: null, value: change }],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
      expect(edited.status).toBe(200)
      expect(await title()).toBe(change)
      const result = await contentImport(a.config, {
        bundle: out,
        replace: 'replace',
        backupTaken: true,
      })
      expect([change, result.problems]).toEqual([change, []])
      expect([change, result.check.counts.update]).toEqual([change, 1])
      expect([change, await title()]).toEqual([change, 'Home title'])
    }
  })

  test('put back by a run that brings no type back, a page whose type is gone stays in the bin, saying why (story 1026)', async () => {
    const { h, config, keys } = await site({ types: ['article'], css: 'site.css', pages: ['Home'] })
    const db = h.server.db
    const home = await new NodeRepository(db).byKeys(keys)
    const { set } = await exportBundle(db, {
      roots: home,
      asGiven: [],
      descendants: true,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: config.siteName,
      nodeId: config.nodeId,
    })
    await new DocumentRepository(db, { nodeState: h.server.schema.nodeState }).delete(
      keys[0] as string,
    )
    // Its content alone, with none of the site's files.
    const { runId } = await importBundle(db, set, { publish: true })
    const away = await revertRun(db, runId as string, { nodeId: 'test' })
    expect(away.recycled).toHaveLength(1)
    expect((await checkRevert(db, away.runId as string)).outstanding).toEqual([])
    const types = new ContentTypeRepository(db)
    await types.delete((await types.byAlias('article'))?.key as string)
    const refused = await revertWhole(db, config, away.runId as string)
    expect(refused.runId).toBeUndefined()
    expect(refused.check.outstanding).toMatchObject([
      {
        code: 'type-gone',
        message: expect.stringContaining(
          '"Home" can’t be restored, because its type "article" has been deleted',
        ),
      },
    ])
    expect((await new NodeRepository(db).byKey(keys[0] as string))?.trashed).toBe(true)
  })

  test('a replace takes back the pages its file carries that are in the recycle bin here', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    const file = await exportAndClose(a.h)

    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    const own = join(temp('file'), 'site.tgz')
    await exportSite(b.h.server.db, b.config, { out: own })
    const db = b.h.server.db
    const away = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(away.problems).toEqual([])
    expect(await live(b.config, db)).toEqual(['About', 'Home'])

    // Its own file again: "Old news" is in the recycle bin. The check says it comes back.
    const { check, summary } = await siteReplaceCheck(b.config, { bundle: own, replace: 'replace' })
    expect(check.check.outstanding).toEqual([])
    expect(summary.restoring).toEqual({ document: 1 })

    // And the replace takes it back out, as the file has it.
    const back = await contentImport(b.config, {
      bundle: own,
      replace: 'replace',
      backupTaken: true,
    })
    expect(back.problems).toEqual([])
    expect(back.runId).toBeDefined()
    expect(await live(b.config, db)).toEqual(['Old news'])
    const published = await db.query<{ published: unknown }>(
      'SELECT d.published FROM document d JOIN node n ON n.id = d.node_id WHERE n.trashed = ? AND n.node_object_type = ?',
      [db.dialect.boolValue(false), ObjectTypes.Document],
    )
    expect(published.map((row) => Boolean(row.published))).toEqual([true])

    // Any other import waits in a workspace, and brings no page back from the bin unasked.
    await giveAdminsInstallCode(b.h)
    const again = await contentImport(b.config, {
      bundle: file,
      backupTaken: true,
      stage: staging(b),
    })
    expect(again.runId).toBeUndefined()
    expect(again.check.findings.map((finding) => finding.code)).toContain('local-trashed')
    expect(await live(b.config, db)).toEqual(['Old news'])

    // Reverting the replace puts "Old news" back in the recycle bin, and brings back what it recycled.
    const reverted = await revertWhole(db, b.config, back.runId as string, {
      resolveAll: 'discard',
    })
    expect(reverted.runId).toBeDefined()
    expect(reverted.recycled).toHaveLength(1)
    expect(await live(b.config, db)).toEqual(['About', 'Home'])
    const binned = await db.query<{ text: string }>(
      'SELECT text FROM node WHERE node_object_type = ? AND trashed = ?',
      [ObjectTypes.Document, db.dialect.boolValue(true)],
    )
    expect(binned.map((row) => String(row.text))).toEqual(['Old news'])

    // And reverting that revert takes it back out again.
    const redone = await revertWhole(db, b.config, reverted.runId as string, {
      resolveAll: 'discard',
    })
    expect(redone.runId).toBeDefined()
    expect(await live(b.config, db)).toContain('Old news')
  }, 30_000)

  // Four sites booted in one test: past CI's 5s default on a busy runner.
  test('--replace-all deletes what the file lacks, and leaves this site’s people (story 478)', async () => {
    const c = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(c.h)
    const d = await site({ types: ['contentPage'], css: 'site.css', pages: ['Old news'] })
    const member = await d.h.post(`${V1}/member`, {
      memberType: { id: (await import('@crombolo/data')).SYSTEM_MEMBER_TYPE.key },
      email: 'old@example.test',
      username: 'old',
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Old' }],
    })
    expect(member.status).toBe(201)
    // No administrator in the file, and none needed: a replace never touches people.
    const result = await contentImport(d.config, {
      bundle: file,
      replace: 'replace-all',
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    expect(result.runId).toBeDefined()
    const db = d.h.server.db
    expect(await live(d.config, db)).toEqual(['Home'])
    const anyTrashed = await db.query(
      'SELECT id FROM node WHERE trashed = ? AND node_object_type = ?',
      [db.dialect.boolValue(true), ObjectTypes.Document],
    )
    expect(anyTrashed).toEqual([])
    expect(await new MemberRepository(db).byUsername('old')).toBeDefined()
  }, 30_000)

  // One process holding two connections to a SQLite file can't wait for itself.
  test.skipIf(dialectUnderTest !== 'postgres')(
    'goes through though a type is saved while it does, which waits for it (story 1069)',
    async () => {
      const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
      const file = await exportAndClose(a.h)
      for (const at of [
        [DocumentRepository.prototype, 'dropAccess'],
        [TransferRunRepository.prototype, 'start'],
      ] as const) {
        const b = await site({ types: ['contentPage'], css: 'site.css', pages: ['Old news'] })
        const { db, schema } = b.h.server
        const { answer, meanwhile } = await typesSavedAt(db, schema.nodeState, at, () =>
          contentImport(b.config, { bundle: file, replace: 'replace-all', backupTaken: true }),
        )
        expect(answer.problems).toEqual([])
        expect(answer.runId).toBeDefined()
        expect(meanwhile).toBe(false)
        expect(await live(b.config, db)).toEqual(['Home'])
      }
    },
    60_000,
  )

  test('takes what it holds in the order a publish does, where a type starts to vary too (story 1069)', async () => {
    const css = 'site.css'
    const a = await site({ types: ['poster'], css, pages: ['Home'], unwatched: true })
    writeFiles(a.root, {
      'schema/schema.ts': schemaTs('2.0.0'),
      'components/content-types/poster.type.ts': type('poster', 'poster').replace(
        'allowAtRoot',
        'variesByCulture: true,\n  allowAtRoot',
      ),
    })
    const node = { nodeId: a.config.nodeId, revision: a.config.schemaRevision }
    expect((await syncSchemaDirectory(a.h.server.db, a.config, node)).action).toBe('applied')
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css, pages: [] })
    // A media type of that name here, so that the media are held as well.
    const { db } = b.h.server
    const pages = await new ContentTypeRepository(db).byAlias('article')
    if (!pages) throw new Error('no type to copy')
    await new ContentTypeRepository(db, { kind: 'media' }).save({
      ...pages,
      key: crypto.randomUUID(),
      alias: 'poster',
      name: 'Poster',
      containers: [],
      properties: [],
    })
    const { save } = ContentTypeRepository.prototype
    let held: number[] = []
    ContentTypeRepository.prototype.save = function (...given) {
      if (held.length === 0) held = [...locksHeld()]
      return save.apply(this, given)
    }
    try {
      const done = await contentImport(b.config, {
        bundle: file,
        replace: 'replace',
        backupTaken: true,
      })
      expect(done.problems).toEqual([])
    } finally {
      ContentTypeRepository.prototype.save = save
    }
    expect(held).toEqual([Locks.Schema, Locks.MediaTree, Locks.ContentTree])
  }, 60_000)

  test('refuses what is not a whole site, and a file without its media unless told', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    await addPhoto(a.h)
    const noMedia = await exportAndClose(a.h, { media: false })
    const b = await site({ types: ['contentPage'], css: 'site.css', pages: ['Old news'] })
    const refused = await contentImport(b.config, {
      bundle: noMedia,
      replace: 'replace',
      backupTaken: true,
    })
    expect(refused.problems.join(' ')).toContain('--allow-missing-media')
    const allowed = await contentImport(b.config, {
      bundle: noMedia,
      replace: 'replace',
      allowMissingBlobs: true,
      backupTaken: true,
    })
    expect(allowed.runId).toBeDefined()
  }, 20_000)

  test('a refusal part-way leaves the files, the schema and the media as they were', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    await addPhoto(a.h)
    const file = await exportAndClose(a.h)
    // The destination has the file's page in its recycle bin: the content
    // check blocks that, inside the transaction, after the prune and the
    // schema sync have run.
    const unpacked = temp('unpacked')
    await extractTarball(file, unpacked)
    const loaded = loadBundle(unpacked)
    const homeKey = loaded.set?.nodes.find((n) => n.kind === 'document')?.key as string

    const b = await site({ types: ['article'], css: 'other.css', pages: [] })
    const articleKey = (await new ContentTypeRepository(b.h.server.db).byAlias('article'))
      ?.key as string
    const clash = await b.h.post(`${V1}/document`, {
      id: homeKey,
      documentType: { id: articleKey },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Clash' }],
    })
    expect(clash.status).toBe(201)
    expect((await b.h.put(`${V1}/document/${homeKey}/move-to-recycle-bin`, {})).status).toBe(200)
    const store = await mediaStoreFor(b.config)
    const mediaBefore = await store.list('')

    const result = await installBundleContent(b.h.server.db, b.config, {
      installTemplates: true,
      bundle: join(unpacked),
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.runId).toBeUndefined()
    expect(existsSync(join(b.root, 'css', 'other.css'))).toBe(true)
    expect(existsSync(join(b.root, 'css', 'site.css'))).toBe(false)
    expect(existsSync(join(b.root, 'components', 'content-types', 'contentPage.type.ts'))).toBe(
      false,
    )
    expect(await new ContentTypeRepository(b.h.server.db).byAlias('contentPage')).toBeUndefined()
    expect(await live(b.config, b.h.server.db)).toEqual([])
    expect((await store.list('')).sort()).toEqual(mediaBefore.sort())
  }, 20_000)
})

/** Everything a file says about the site, without what differs every time it is written. */
async function contents(file: string): Promise<Record<string, unknown>> {
  const dir = temp('compare')
  await extractTarball(file, dir)
  const loaded = loadBundle(dir)
  expect(loaded.problems).toEqual([])
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !/(date|At|At\b|^id$|createdBy|integrity)$/i.test(key))
          .map(([key, v]) => [key, strip(v)]),
      )
    return value
  }
  const out: Record<string, unknown> = {}
  for (const [path, disk] of loaded.files) out[path] = readFileSync(disk, 'utf8')
  for (const [key, disk] of loaded.blobs) out[`blob:${key}`] = readFileSync(disk).toString('base64')
  out.nodes = strip([...(loaded.set?.nodes ?? [])].sort((x, y) => x.key.localeCompare(y.key)))
  const manifest = loaded.set?.manifest
  out.manifest = strip({
    counts: manifest?.counts,
    carries: manifest?.carries,
    blobs: manifest?.blobs,
    scope: manifest?.scope,
    requires: manifest?.requires,
  })
  return out
}

/** Binds a hostname to a page, as the Culture and Hostnames dialog does. */
async function bind(h: Harness, key: string, domainName: string): Promise<void> {
  const node = await new NodeRepository(h.server.db).byKey(key)
  const language = (
    await h.server.db.query<{ iso_code: string }>('SELECT iso_code FROM language')
  )[0]
  const result = await new DomainRepository(h.server.db).setForNode(node?.id as number, {
    defaultIsoCode: null,
    domains: [{ domainName, isoCode: String(language?.iso_code) }],
  })
  expect(result).toEqual({ status: 'ok' })
}

const hostnamesOf = async (h: Harness, key: string) => {
  const node = await new NodeRepository(h.server.db).byKey(key)
  return (await new DomainRepository(h.server.db).forNode(node?.id as number)).domains.map(
    (d) => d.domainName,
  )
}

/**
 * Story 159: hostnames belong to where a site runs. The file never carries
 * them, so a copy cannot route as the original, and a replace leaves the
 * target's on every page the file also has.
 */
// Story 424: a replace takes the file's schema whatever its version.
describe(`a replace and the schema's version (${dialectUnderTest}, story 424)`, () => {
  test('a file whose schema is older is taken by a replace, said beforehand, and changes nothing in Main by any other import', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home'] })
    const file = await exportAndClose(a.h)
    const b = await site({
      types: ['article', 'contentPage'],
      css: 'site.css',
      pages: ['Old news'],
      version: '2.0.0',
    })
    const db = b.h.server.db

    const { summary } = await siteReplaceCheck(b.config, { bundle: file, replace: 'replace' })
    expect(summary.schema).toEqual({ from: '2.0.0', to: '1.0.0', retiredTypes: ['article'] })
    expect((await currentSchemaState(db)).version).toBe('2.0.0')
    expect(await live(b.config, db)).toEqual(['Old news'])

    const plain = await contentImport(b.config, {
      bundle: file,
      resolveAll: 'take-bundle',
      replaceFiles: true,
      backupTaken: true,
      stage: staging(b),
    })
    expect(plain.runId).toBeUndefined()
    expect((await currentSchemaState(db)).version).toBe('2.0.0')
    expect(await live(b.config, db)).toEqual(['Old news'])

    const replaced = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(replaced.problems).toEqual([])
    expect(replaced.runId).toBeDefined()
    expect((await currentSchemaState(db)).version).toBe('1.0.0')
    expect(await live(b.config, db)).toEqual(['Home'])
    expect(readFileSync(join(b.root, 'schema', 'schema.ts'), 'utf8')).toContain('1.0.0')
    expect(existsSync(join(b.root, 'components', 'content-types', 'article.type.ts'))).toBe(false)
  }, 30_000)

  test('a site with no schema files is exported and replaced from its own file, as before', async () => {
    const root = temp('plain')
    for (const dir of ['schema', 'components', 'css', 'scripts', 'media'])
      mkdirSync(join(root, dir), { recursive: true })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        scriptsDir: join(root, 'scripts'),
        mediaDir: join(root, 'media'),
        sqliteFile: join(root, 'site.sqlite'),
      },
    })
    open.push(h)
    const out = join(temp('file'), 'site.tgz')
    await exportSite(h.server.db, h.server.config, { out })
    const { summary } = await siteReplaceCheck(h.server.config, { bundle: out, replace: 'replace' })
    expect(summary.schema?.refused).toBeUndefined()
    const replaced = await contentImport(h.server.config, {
      bundle: out,
      replace: 'replace',
      backupTaken: true,
    })
    expect(replaced.problems).toEqual([])
    expect(replaced.runId).toBeDefined()
  }, 30_000)

  test('a file with no schema is refused, saying so', async () => {
    const a = await site({ types: [], css: 'site.css', pages: [] })
    a.h.server.config.schemaDir = temp('no-schema')
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['contentPage'], css: 'site.css', pages: ['Old news'] })
    const { summary } = await siteReplaceCheck(b.config, { bundle: file, replace: 'replace' })
    expect(summary.schema?.refused).toContain('carries no schema')
    const refused = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(refused.runId).toBeUndefined()
    expect(refused.problems.join(' ')).toContain('carries no schema')
    expect(await live(b.config, b.h.server.db)).toEqual(['Old news'])
    expect(await new ContentTypeRepository(b.h.server.db).byAlias('contentPage')).toBeDefined()
  }, 30_000)

  test('a site whose types are only in its database carries them, and is given its files (story 427)', async () => {
    const a = await site({
      types: ['contentPage'],
      css: 'site.css',
      pages: ['Home'],
      unwatched: true,
    })
    const folder = join(a.root, 'schema')
    rmSync(folder, { recursive: true })
    rmSync(join(a.root, 'components', 'content-types', 'contentPage.type.ts'))
    mkdirSync(folder)
    const db = a.h.server.db
    const before = await currentSchemaState(db)
    // Never synced from files: its types were only ever in the database.
    await db.q.updateTable('schema_state').set({ hash: null }).execute()

    const out = join(temp('file'), 'site.tgz')
    const first = await exportSite(db, a.config, { out })
    expect(first.schema).toEqual({ from: 'database', given: true })
    const given = loadSchemaDirectory(folder)
    expect(given.set.contentTypes.map((t) => t.alias)).toContain('contentPage')
    expect(given.set.version).toBe(before.version)
    // A node that starts from them, in production, applies nothing and starts.
    const started = await syncSchemaDirectory(
      db,
      a.config,
      { nodeId: 'another', revision: a.config.schemaRevision },
      { mode: 'production' },
    )
    expect(started.action).toBe('skipped-same')
    // The next export carries the files as they stand, and writes nothing.
    const again = await exportSite(db, a.config, { out: join(temp('file'), 'again.tgz') })
    expect(again.schema).toBeUndefined()
    const file = await exportAndClose(a.h)

    const b = await site({ types: ['article'], css: 'site.css', pages: ['Old news'] })
    const replaced = await contentImport(b.config, {
      bundle: out,
      replace: 'replace',
      backupTaken: true,
    })
    expect(replaced.problems).toEqual([])
    expect(await new ContentTypeRepository(b.h.server.db).byAlias('contentPage')).toBeDefined()
    expect(existsSync(file)).toBe(true)
  }, 60_000)

  test('a site with a schema store is given them there, unless the store holds files (427)', async () => {
    const a = await site({
      types: ['contentPage'],
      css: 'site.css',
      pages: ['Home'],
      unwatched: true,
    })
    // Its types only in the database, as the store is to be given them.
    rmSync(join(a.root, 'components', 'content-types', 'contentPage.type.ts'))
    const db = a.h.server.db
    const remote = temp('store')
    const schemaStore = schemaStoreOver(fileSystemMediaStore(remote))
    const config = () => {
      const cache = temp('cache')
      return {
        ...a.config,
        schemaStore,
        schemaWritable: true,
        schemaDir: cache,
        schemaCacheDir: cache,
      }
    }
    const given = await exportSite(db, config(), { out: join(temp('file'), 'one.tgz') })
    expect(given.schema).toEqual({ from: 'database', given: true })
    expect(await schemaStore.list()).toContain('schema.ts')
    // A page type's file is the site's components', which the store does not hold.
    expect(existsSync(join(a.root, 'components', 'content-types', 'contentPage.type.ts'))).toBe(
      true,
    )
    // A node that starts from the store applies nothing.
    const node = config()
    await useSchemaStore(node)
    const started = await syncSchemaDirectory(
      db,
      node,
      { nodeId: 'another', revision: node.schemaRevision },
      { mode: 'production' },
    )
    expect(started.action).toBe('skipped-same')
    // A node that did not read the store leaves it alone. The definitions the first export gave
    // the site's components are taken away again, so this one has none either (story 527).
    rmSync(join(a.root, 'components', 'content-types', 'contentPage.type.ts'))
    for (const dir of ['data-types', 'media-types', 'forms', 'workflows'])
      rmSync(join(a.root, 'components', dir), { recursive: true, force: true })
    const unread = await exportSite(db, config(), { out: join(temp('file'), 'two.tgz') })
    expect(unread.schema).toMatchObject({ given: false, why: expect.stringContaining('store') })
  }, 30_000)

  test('where its files cannot be written, or look to be elsewhere, the site is left as it is and says why (427)', async () => {
    const a = await site({
      types: ['contentPage'],
      css: 'site.css',
      pages: ['Home'],
      unwatched: true,
    })
    const db = a.h.server.db
    const before = (await currentSchemaState(db)).hash
    const elsewhere = temp('empty')
    const components = temp('empty-components')
    const out = () => join(temp('file'), 'site.tgz')
    const readOnly = await exportSite(
      db,
      { ...a.config, schemaDir: elsewhere, componentsDir: components, schemaWritable: false },
      { out: out() },
    )
    expect(readOnly.schema).toMatchObject({ given: false, why: expect.stringContaining('written') })
    // The site's types changed in its database since the files this node lacks.
    await updateSchemaStateHash(db, (await currentSchemaState(db)).id, 'synced-from-other-files')
    const lacking = await exportSite(
      db,
      { ...a.config, schemaDir: elsewhere, componentsDir: components, schemaWritable: true },
      { out: out() },
    )
    expect(lacking.schema).toMatchObject({
      given: false,
      why: expect.stringContaining('does not have'),
    })
    expect(lacking.sections.schema).toBeGreaterThan(0)
    for (const dir of [elsewhere, components])
      expect(
        readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()),
      ).toEqual([])
    expect((await currentSchemaState(db)).hash).toBe('synced-from-other-files')
    expect(before).not.toBeNull()
  }, 30_000)
})

/** A page or media type allowing the given children, which are types in files beside it. */
const placingType = (kind: 'page' | 'media', alias: string, children: string[]) => {
  const make = kind === 'page' ? 'pageType' : 'mediaType'
  return `import { ${make}, textstring } from '@crombolo/crombolo/schema'
${children.map((child) => `import { ${child} } from './${child}.type.ts'`).join('\n')}

export const ${alias} = ${make}({
  name: '${alias}',
  allowAtRoot: true,
  get allowChildren() {
    return [${children.join(', ')}]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`
}

describe(`story 651: a replace moves a page where the file's types allow it (${dialectUnderTest})`, () => {
  /**
   * A site where `home` and `gallery` allow `searchPage` and `picture` (`allow`), or do not; a
   * `section` and a `box` always do.
   */
  const typeFiles = (allow: boolean) => ({
    'components/content-types/searchPage.type.ts': placingType('page', 'searchPage', []),
    'components/content-types/section.type.ts': placingType('page', 'section', ['searchPage']),
    'components/content-types/home.type.ts': placingType(
      'page',
      'home',
      allow ? ['section', 'searchPage'] : ['section'],
    ),
    'components/media-types/picture.type.ts': placingType('media', 'picture', []),
    'components/media-types/box.type.ts': placingType('media', 'box', ['picture']),
    'components/media-types/gallery.type.ts': placingType(
      'media',
      'gallery',
      allow ? ['box', 'picture'] : ['box'],
    ),
  })

  async function placed() {
    const root = temp('site')
    for (const dir of [
      'components/content-types',
      'components/media-types',
      'css',
      'scripts',
      'media',
    ])
      mkdirSync(join(root, dir), { recursive: true })
    writeFiles(root, { 'schema/schema.ts': schemaTs(), ...typeFiles(true) })
    for (const alias of ['home', 'section', 'searchPage'])
      writeFiles(root, {
        [`components/content-types/${alias}.tsx`]: 'export default () => <main />\n',
      })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        scriptsDir: join(root, 'scripts'),
        mediaDir: join(root, 'media'),
        sqliteFile: join(root, 'site.sqlite'),
      },
    })
    open.push(h)
    const db = h.server.db
    const pageType = async (alias: string) =>
      (await new ContentTypeRepository(db).byAlias(alias))?.key as string
    const mediaType = async (alias: string) =>
      (await new ContentTypeRepository(db, { kind: 'media' }).byAlias(alias))?.key as string
    const make = async (
      kind: 'document' | 'media',
      type: string,
      name: string,
      parent: string | null,
    ) => {
      const created = await h.post(`${V1}/${kind}`, {
        [kind === 'document' ? 'documentType' : 'mediaType']: {
          id: kind === 'document' ? await pageType(type) : await mediaType(type),
        },
        parent: parent ? { id: parent } : null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      })
      expect([name, created.status]).toEqual([name, 201])
      return created.headers.get('umb-generated-resource') as string
    }
    const home = await make('document', 'home', 'Home', null)
    const folder = await make('document', 'section', 'Section', null)
    const search = await make('document', 'searchPage', 'Search', home)
    const gallery = await make('media', 'gallery', 'Gallery', null)
    const box = await make('media', 'box', 'Box', null)
    const picture = await make('media', 'picture', 'Picture', gallery)
    const config = h.server.config
    /** The site's types allow the children, or not, as its files then say. */
    const typesAllow = async (allow: boolean) => {
      writeFiles(root, typeFiles(allow))
      await syncSchemaDirectory(
        db,
        config,
        { nodeId: 'test', revision: config.schemaRevision },
        { mode: 'development' },
      )
    }
    const exported = async () => {
      const out = join(temp('file'), 'site.tgz')
      await exportSite(db, config, { out })
      return out
    }
    const replace = (bundle: string) =>
      contentImport(config, { bundle, replace: 'replace', backupTaken: true })
    const where = async (_kind: 'document' | 'media', key: string) => {
      const [row] = await db.query<{ parent: string | null; trashed: unknown }>(
        'SELECT p.unique_id AS parent, n.trashed FROM node n LEFT JOIN node p ON p.id = n.parent_id WHERE n.unique_id = ?',
        [key],
      )
      if (!row) return 'missing'
      if (row.trashed) return 'recycle bin'
      return String(row.parent).toLowerCase()
    }
    return {
      h,
      config,
      home,
      folder,
      search,
      gallery,
      box,
      picture,
      typesAllow,
      exported,
      replace,
      where,
    }
  }

  test('a move the file’s types allow is taken, though the site’s own do not', async () => {
    const s = await placed()
    const allowing = await s.exported()
    await s.typesAllow(false)
    const denying = await s.exported()
    // The first part: its types do not allow Search under Home, or Picture under Gallery.
    expect((await s.replace(denying)).problems).toEqual([])

    // Moved since, to a parent that allows them.
    const moved = await s.h.put(`${V1}/document/${s.search}/move`, {
      target: { id: s.folder },
    })
    expect(moved.status).toBe(200)
    const movedMedia = await s.h.put(`${V1}/media/${s.picture}/move`, {
      target: { id: s.box },
    })
    expect(movedMedia.status).toBe(200)

    // The whole file brings types that allow them back where it has them: said beforehand,
    // and done.
    const { check } = await siteReplaceCheck(s.config, { bundle: allowing, replace: 'replace' })
    expect(check.check.outstanding).toEqual([])
    const back = await s.replace(allowing)
    expect(back.check.outstanding).toEqual([])
    expect(back.problems).toEqual([])
    expect(await s.where('document', s.search)).toBe(s.home)
    expect(await s.where('media', s.picture)).toBe(s.gallery)

    // From the recycle bin likewise, the site's types again refusing them.
    expect((await s.replace(denying)).problems).toEqual([])
    await s.typesAllow(false)
    expect((await s.h.put(`${V1}/document/${s.search}/move-to-recycle-bin`, {})).status).toBe(200)
    expect((await s.h.put(`${V1}/media/${s.picture}/move-to-recycle-bin`, {})).status).toBe(200)
    expect(await s.where('document', s.search)).toBe('recycle bin')
    const restored = await s.replace(allowing)
    expect(restored.check.outstanding).toEqual([])
    expect(await s.where('document', s.search)).toBe(s.home)
    expect(await s.where('media', s.picture)).toBe(s.gallery)
  }, 60_000)

  test('a move the file’s own types refuse is still refused, as before', async () => {
    const s = await placed()
    await s.typesAllow(false)
    const denying = await s.exported()
    expect((await s.replace(denying)).problems).toEqual([])
    await s.typesAllow(true)
    await s.h.put(`${V1}/document/${s.search}/move`, { target: { id: s.folder } })
    await s.h.put(`${V1}/media/${s.picture}/move`, { target: { id: s.box } })

    // The site's types allow them under Home and Gallery; the file's do not.
    const before = await siteReplaceCheck(s.config, { bundle: denying, replace: 'replace' })
    expect(before.check.check.outstanding.map((finding) => finding.code)).toEqual([
      'move-refused',
      'move-refused',
    ])
    const refused = await s.replace(denying)
    expect(refused.runId).toBeUndefined()
    expect(
      refused.check.outstanding.map((finding) => [finding.code, finding.message]).sort(),
    ).toEqual([
      ['move-refused', 'the bundle moves "Picture", but "picture" isn\'t allowed under "Gallery".'],
      ['move-refused', 'the bundle moves "Search", but "searchPage" isn\'t allowed under "Home".'],
    ])
    expect(await s.where('document', s.search)).toBe(s.folder)
    expect(await s.where('media', s.picture)).toBe(s.box)
  }, 60_000)
})

describe(`hostnames (${dialectUnderTest})`, () => {
  test('never travel in the file, and a replace keeps the target’s', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    const home = a.keys[0] as string
    await bind(a.h, home, 'www.original.example')
    const file = await exportAndClose(a.h)

    const unpacked = temp('unpacked')
    await extractTarball(file, unpacked)
    for (const path of new Bun.Glob('**/*').scanSync({ cwd: unpacked }))
      expect([
        path,
        readFileSync(join(unpacked, path), 'utf8').includes('original.example'),
      ]).toEqual([path, false])

    // A staging copy: the same pages, by key, answering on its own address.
    const b = await site({ types: ['contentPage'], css: 'site.css', pages: [] })
    const first = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(first.problems).toEqual([])
    expect(await hostnamesOf(b.h, home)).toEqual([])
    await bind(b.h, home, 'staging.example')

    // Copied over again: the pages are the file's, the address stays staging's.
    const again = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(again.problems).toEqual([])
    expect(await hostnamesOf(b.h, home)).toEqual(['staging.example'])
  }, 30_000)
})

describe(`the round trip (${dialectUnderTest})`, () => {
  test('a site exported, started elsewhere and exported again comes out the same', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    await addPhoto(a.h)
    await a.h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    const first = await exportAndClose(a.h)

    // Started elsewhere: an empty site, as `start --from` scaffolds one, then
    // the file imported over it.
    const root = temp('elsewhere')
    for (const dir of ['schema', 'components', 'css', 'scripts', 'media'])
      mkdirSync(join(root, dir), { recursive: true })
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        scriptsDir: join(root, 'scripts'),
        mediaDir: join(root, 'media'),
        sqliteFile: join(root, 'site.sqlite'),
      },
    })
    open.push(h)
    const imported = await contentImport(h.server.config, {
      bundle: first,
      replace: 'replace',
      backupTaken: true,
    })
    expect(imported.problems).toEqual([])
    expect(imported.runId).toBeDefined()
    // Story 383: into a site with no pages, it is the site's first change.
    expect((await new ChangeRepository(h.server.db).byId(imported.runId as string))?.kind).toBe(
      'bundle',
    )
    expect(await new NodeRepository(h.server.db).roots(ObjectTypes.Document, 0, 10)).toMatchObject({
      total: 2,
    })
    const second = await exportAndClose(h)

    expect(await contents(second)).toEqual(await contents(first))
  }, 20_000)
})

describe(`story 492: a replace's change (${dialectUnderTest})`, () => {
  test('exports as a change that deletes what it replaced, with the files it wrote and removed', async () => {
    const a = await site({ types: ['contentPage'], css: 'site.css', pages: ['Home', 'About'] })
    const file = await exportAndClose(a.h)
    const b = await site({ types: ['article'], css: 'other.css', pages: ['Old news'] })
    const result = await contentImport(b.config, {
      bundle: file,
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    const token = await b.h.bearer()
    const response = await b.h.server.fetch(
      new Request(`http://localhost${BACKOFFICE}/crombolo/api/changes/${result.runId}/bundle`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    expect(response.status, await response.clone().text()).toBe(200)
    const packed = join(temp('change'), 'change.tgz')
    writeFileSync(packed, new Uint8Array(await response.arrayBuffer()))
    const { change } = await unpackChange(packed)
    expect(change.kind).toBe('replace')
    expect(change.pages.map((p) => p.action).sort()).toEqual(['create', 'create', 'delete'])
    const files = new Map(change.files.map((f) => [f.path, f]))
    expect(files.get('stylesheets/other.css')).toMatchObject({ after: null })
    expect(files.get('stylesheets/site.css')).toMatchObject({ before: null })
    expect(files.get('components/content-types/article.tsx')?.after).toBeNull()
    expect(files.get('components/content-types/contentPage.type.ts')?.before).toBeNull()
  }, 20_000)
})
