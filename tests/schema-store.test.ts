/**
 * Schema in shared storage, so a deployed site can own its own metadata.
 *
 * The store is the truth and the local directory is a cache of it, so what these
 * hold to is the mirror in both directions: what the store has is what the node
 * loads, what the node writes is what the store keeps, and a file that has gone
 * from one is gone from the other. A stale cache resurrecting a deleted user
 * group is the failure worth preventing.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository } from '@crombolo/data'
import {
  fileSystemMediaStore,
  materialiseSchema,
  publishSchema,
  type SchemaStore,
  schemaStoreOver,
} from '@crombolo/server'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, schemaTs } from './support/schema-files.ts'

const dirs: string[] = []
const open: Harness[] = []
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

/** A store backed by a directory, which is what the file-system media store is. */
const storeIn = (dir: string): SchemaStore => schemaStoreOver(fileSystemMediaStore(dir))

const userGroup = (alias: string, name: string) =>
  `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = userGroup({ name: '${name}', icon: 'icon-users', sections: ['content'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`
const HOME = userGroup('reviewers', 'Reviewers')
const ARTICLE = userGroup('authors', 'Authors')

describe('materialising a store', () => {
  test('copies every schema file into the directory the loader reads', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(remote, 'user-groups'), { recursive: true })
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(remote, 'user-groups', 'reviewers.ts'), HOME)

    const keys = await materialiseSchema(storeIn(remote), local)

    expect(keys.sort()).toEqual(['schema.ts', 'user-groups/reviewers.ts'])
    expect(readFileSync(join(local, 'user-groups', 'reviewers.ts'), 'utf8')).toBe(HOME)
  })

  test('is a mirror: a group deleted from the store is deleted from a stale cache', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(remote, 'user-groups'), { recursive: true })
    writeFileSync(join(remote, 'user-groups', 'reviewers.ts'), HOME)
    writeFileSync(join(remote, 'user-groups', 'authors.ts'), ARTICLE)
    await materialiseSchema(storeIn(remote), local)
    expect(existsSync(join(local, 'user-groups', 'authors.ts'))).toBe(true)

    // Somebody removes the group; this node restarts with yesterday's cache.
    rmSync(join(remote, 'user-groups', 'authors.ts'))
    await materialiseSchema(storeIn(remote), local)

    expect(existsSync(join(local, 'user-groups', 'authors.ts'))).toBe(false)
    expect(existsSync(join(local, 'user-groups', 'reviewers.ts'))).toBe(true)
  })

  test('ignores anything in the bucket that is not schema', async () => {
    const remote = temp('store')
    const local = temp('cache')
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(remote, 'notes.txt'), 'not schema')
    const keys = await materialiseSchema(storeIn(remote), local)
    expect(keys).toEqual(['schema.ts'])
    expect(existsSync(join(local, 'notes.txt'))).toBe(false)
  })

  test('an empty store leaves an empty directory rather than failing', async () => {
    const local = temp('cache')
    expect(await materialiseSchema(storeIn(temp('store')), local)).toEqual([])
    expect(existsSync(local)).toBe(true)
  })
})

describe('publishing back', () => {
  test('sends what the node wrote, so it outlives the container', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'user-groups'), { recursive: true })
    writeFileSync(join(local, 'user-groups', 'reviewers.ts'), HOME)

    const report = await publishSchema(storeIn(remote), local)

    expect(report.written).toEqual(['user-groups/reviewers.ts'])
    expect(readFileSync(join(remote, 'user-groups', 'reviewers.ts'), 'utf8')).toBe(HOME)
  })

  test('skips files that have not changed, so a rewrite of everything is cheap', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'user-groups'), { recursive: true })
    writeFileSync(join(local, 'user-groups', 'reviewers.ts'), HOME)
    const store = storeIn(remote)
    await publishSchema(store, local)

    // `rewriteAll` rewrites every file after a move; nothing should be re-sent.
    expect(await publishSchema(store, local)).toEqual({ written: [], removed: [] })

    writeFileSync(
      join(local, 'user-groups', 'reviewers.ts'),
      HOME.replace('Reviewers', 'Senior reviewers'),
    )
    expect((await publishSchema(store, local)).written).toEqual(['user-groups/reviewers.ts'])
  })

  test('removes from the store what the node deleted', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'user-groups'), { recursive: true })
    writeFileSync(join(local, 'user-groups', 'reviewers.ts'), HOME)
    writeFileSync(join(local, 'user-groups', 'authors.ts'), ARTICLE)
    const store = storeIn(remote)
    await publishSchema(store, local)

    rmSync(join(local, 'user-groups', 'authors.ts'))
    const report = await publishSchema(store, local)

    expect(report.removed).toEqual(['user-groups/authors.ts'])
    expect(await store.list()).toEqual(['user-groups/reviewers.ts'])
  })

  test('a round trip leaves both sides identical', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'user-groups'), { recursive: true })
    writeFileSync(join(local, 'schema.ts'), schemaTs('2.1.0'))
    writeFileSync(join(local, 'user-groups', 'reviewers.ts'), HOME)
    writeFileSync(join(local, 'user-groups', 'authors.ts'), ARTICLE)
    const store = storeIn(remote)
    await publishSchema(store, local)

    const elsewhere = temp('other-node')
    await materialiseSchema(store, elsewhere)

    for (const key of ['schema.ts', 'user-groups/reviewers.ts', 'user-groups/authors.ts']) {
      expect(readFileSync(join(elsewhere, ...key.split('/')), 'utf8')).toBe(
        readFileSync(join(local, ...key.split('/')), 'utf8'),
      )
    }
  })

  test('a store that never answers is given up on in bounded time (story 559)', async () => {
    const local = temp('cache')
    writeFileSync(join(local, 'schema.ts'), schemaTs('2.1.0'))
    const silent: SchemaStore = {
      description: 'a store that never answers',
      list: () => new Promise(() => {}),
      read: () => new Promise(() => {}),
      write: () => new Promise(() => {}),
      remove: () => new Promise(() => {}),
    }
    const started = performance.now()
    await expect(publishSchema(silent, local, 100)).rejects.toThrow('did not answer')
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe('a node backed by a store', () => {
  const DOCUMENT_TYPE = {
    alias: 'landingPage',
    name: 'Landing Page',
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
    properties: [],
    containers: [],
    compositions: [],
    allowedDocumentTypes: [],
    allowedTemplates: [],
    defaultTemplate: null,
    parent: null,
  }

  test('loads its schema from the store', async () => {
    const remote = temp('store')
    mkdirSync(join(remote, 'user-groups'), { recursive: true })
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(remote, 'user-groups', 'reviewers.ts'), HOME)

    const h = await signedInServer({
      config: { schemaStore: storeIn(remote), schemaCacheDir: temp('cache') },
    })
    open.push(h)

    // It booted from the store rather than from a directory in the image.
    expect(await new UserGroupRepository(h.server.db).byAlias('reviewers')).toBeDefined()

    // A store says the nodes' disks do not last, so installing packages on one is off.
    expect(h.server.config.runtimeInstalls).toBe(false)
  })

  test('a webhook kept with the files goes to the store, and survives a restart', async () => {
    const remote = temp('store')
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    const config = { schemaStore: storeIn(remote), schemaCacheDir: temp('cache') }
    const h = await signedInServer({ config })
    open.push(h)
    const created = await h.post(`${V1}/webhook`, {
      enabled: true,
      name: 'Search',
      url: 'https://search.example/hook',
      contentTypeKeys: [],
      headers: {},
      events: ['Crombolo.ContentPublish'],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    // Named for the alias its name gives it (story 161).
    expect(await storeIn(remote).list()).toContain('webhooks/search.ts')

    // The first node stops, as in a restart, before the next one resets the database.
    open.splice(open.indexOf(h), 1)
    await h.db.close()

    // A new node, with a cache of its own, finds it.
    const next = await signedInServer({ config: { ...config, schemaCacheDir: temp('cache') } })
    open.push(next)
    expect((await next.call(`${V1}/webhook/${key}`)).status).toBe(200)
  })

  test('without a store, a read-only environment still refuses schema writes', async () => {
    // The refusal is about a schema directory this environment does not own, so
    // there has to be one for it to be refused over.
    const schemaDir = temp('schema')
    mkdirSync(join(schemaDir, 'user-groups'), { recursive: true })
    writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(schemaDir, 'user-groups', 'reviewers.ts'), HOME)

    const h = await signedInServer({ config: { schemaDir, schemaWritable: false } })
    open.push(h)
    const refused = await h.post(`${V1}/document-type`, DOCUMENT_TYPE)
    // The database write is refused before it happens, naming the file to change.
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('kept with this site')
  })
})
