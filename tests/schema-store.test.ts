/**
 * Schema in shared storage, so a deployed site can own its own metadata.
 *
 * The store is the truth and the local directory is a cache of it, so what these
 * hold to is the mirror in both directions: what the store has is what the node
 * loads, what the node writes is what the store keeps, and a file that has gone
 * from one is gone from the other. A stale cache resurrecting a deleted document
 * type is the failure worth preventing.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DataTypeRepository } from '@crombolo/data'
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

const dataType = (alias: string, name: string) =>
  `import { dataType } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = dataType({ name: '${name}', editor: 'Umbraco.TextBox' })\n`
const HOME = dataType('headline', 'Headline')
const ARTICLE = dataType('summary', 'Summary')

describe('materialising a store', () => {
  test('copies every schema file into the directory the loader reads', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(remote, 'data-types'), { recursive: true })
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(remote, 'data-types', 'headline.type.ts'), HOME)

    const keys = await materialiseSchema(storeIn(remote), local)

    expect(keys.sort()).toEqual(['data-types/headline.type.ts', 'schema.ts'])
    expect(readFileSync(join(local, 'data-types', 'headline.type.ts'), 'utf8')).toBe(HOME)
  })

  test('is a mirror: a type deleted from the store is deleted from a stale cache', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(remote, 'data-types'), { recursive: true })
    writeFileSync(join(remote, 'data-types', 'headline.type.ts'), HOME)
    writeFileSync(join(remote, 'data-types', 'summary.type.ts'), ARTICLE)
    await materialiseSchema(storeIn(remote), local)
    expect(existsSync(join(local, 'data-types', 'summary.type.ts'))).toBe(true)

    // Somebody removes the type; this node restarts with yesterday's cache.
    rmSync(join(remote, 'data-types', 'summary.type.ts'))
    await materialiseSchema(storeIn(remote), local)

    expect(existsSync(join(local, 'data-types', 'summary.type.ts'))).toBe(false)
    expect(existsSync(join(local, 'data-types', 'headline.type.ts'))).toBe(true)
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
    mkdirSync(join(local, 'data-types'), { recursive: true })
    writeFileSync(join(local, 'data-types', 'headline.type.ts'), HOME)

    const report = await publishSchema(storeIn(remote), local)

    expect(report.written).toEqual(['data-types/headline.type.ts'])
    expect(readFileSync(join(remote, 'data-types', 'headline.type.ts'), 'utf8')).toBe(HOME)
  })

  test('skips files that have not changed, so a rewrite of everything is cheap', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'data-types'), { recursive: true })
    writeFileSync(join(local, 'data-types', 'headline.type.ts'), HOME)
    const store = storeIn(remote)
    await publishSchema(store, local)

    // `rewriteAll` rewrites every file after a move; nothing should be re-sent.
    expect(await publishSchema(store, local)).toEqual({ written: [], removed: [] })

    writeFileSync(
      join(local, 'data-types', 'headline.type.ts'),
      HOME.replace('Headline', 'Heading'),
    )
    expect((await publishSchema(store, local)).written).toEqual(['data-types/headline.type.ts'])
  })

  test('removes from the store what the node deleted', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'data-types'), { recursive: true })
    writeFileSync(join(local, 'data-types', 'headline.type.ts'), HOME)
    writeFileSync(join(local, 'data-types', 'summary.type.ts'), ARTICLE)
    const store = storeIn(remote)
    await publishSchema(store, local)

    rmSync(join(local, 'data-types', 'summary.type.ts'))
    const report = await publishSchema(store, local)

    expect(report.removed).toEqual(['data-types/summary.type.ts'])
    expect(await store.list()).toEqual(['data-types/headline.type.ts'])
  })

  test('a round trip leaves both sides identical', async () => {
    const remote = temp('store')
    const local = temp('cache')
    mkdirSync(join(local, 'data-types'), { recursive: true })
    writeFileSync(join(local, 'schema.ts'), schemaTs('2.1.0'))
    writeFileSync(join(local, 'data-types', 'headline.type.ts'), HOME)
    writeFileSync(join(local, 'data-types', 'summary.type.ts'), ARTICLE)
    const store = storeIn(remote)
    await publishSchema(store, local)

    const elsewhere = temp('other-node')
    await materialiseSchema(store, elsewhere)

    for (const key of ['schema.ts', 'data-types/headline.type.ts', 'data-types/summary.type.ts']) {
      expect(readFileSync(join(elsewhere, ...key.split('/')), 'utf8')).toBe(
        readFileSync(join(local, ...key.split('/')), 'utf8'),
      )
    }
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

  const MEDIA_TYPE = {
    alias: 'brochure',
    name: 'Brochure',
    icon: 'icon-document',
    description: null,
    allowedAsRoot: true,
    variesByCulture: false,
    variesBySegment: false,
    isElement: false,
    allowedInLibrary: false,
    collection: null,
    properties: [],
    containers: [],
    compositions: [],
    allowedMediaTypes: [],
    parent: null,
  }

  test('loads its schema from the store, and publishes a change back for other nodes', async () => {
    const remote = temp('store')
    mkdirSync(join(remote, 'data-types'), { recursive: true })
    writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(remote, 'data-types', 'headline.type.ts'), HOME)

    const h = await signedInServer({
      config: { schemaStore: storeIn(remote), schemaCacheDir: temp('cache') },
    })
    open.push(h)

    // It booted from the store rather than from a directory in the image.
    expect(await new DataTypeRepository(h.server.db).byAlias('headline')).toBeDefined()

    // A store says the nodes' disks do not last, so installing packages on one is off.
    expect(h.server.config.runtimeInstalls).toBe(false)
    // A store makes writes durable, so the environment is writable without asking.
    // A media type's file is under schema/, which the store holds.
    const created = await h.post(`${V1}/media-type`, MEDIA_TYPE)
    expect(created.status).toBe(201)

    // The new type is in the store, so the next node to boot has it.
    const store = storeIn(remote)
    const file = (await store.list()).find((key) => key.startsWith('media-types/'))
    expect(file).toEndWith('.type.ts')

    const elsewhere = temp('other-node')
    await materialiseSchema(store, elsewhere)
    const carried = readFileSync(join(elsewhere, ...(file as string).split('/')), 'utf8')
    expect(carried).toContain('export const brochure = mediaType(')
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
    mkdirSync(join(schemaDir, 'data-types'), { recursive: true })
    writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(schemaDir, 'data-types', 'headline.type.ts'), HOME)

    const h = await signedInServer({ config: { schemaDir, schemaWritable: false } })
    open.push(h)
    const refused = await h.post(`${V1}/document-type`, DOCUMENT_TYPE)
    // The database write is refused before it happens, naming the file to change.
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('kept with this site')
  })
})
