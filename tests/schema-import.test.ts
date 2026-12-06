/**
 * Importing schema files into a running node.
 *
 * The point of the feature is that the files are the source of truth and the
 * database is a view of them, so a definition changed by a commit, or by another
 * node publishing to the shared store, reaches the runtime without a restart — and says first what it is about to do.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import {
  fileSystemMediaStore,
  publishSchema,
  type SchemaStore,
  schemaStoreOver,
} from '@crombolo/server'
import { type Harness, signedInServer, signInAsGroup } from './support/harness.ts'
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

const IMPORT = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/schema-import`

const temp = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const storeIn = (dir: string): SchemaStore => schemaStoreOver(fileSystemMediaStore(dir))

const group = (alias: string, name: string) =>
  `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = userGroup({ name: '${name}', icon: 'icon-users', sections: ['content'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`

/** Writes a user group into a schema directory. */
const define = (schemaDir: string, alias: string, name: string) => {
  mkdirSync(join(schemaDir, 'user-groups'), { recursive: true })
  writeFileSync(join(schemaDir, 'user-groups', `${alias}.ts`), group(alias, name))
}

/** A schema directory with one user group, and the server reading it. */
async function site(options: { store?: boolean } = {}) {
  const schemaDir = join(temp('site'), 'schema')
  mkdirSync(schemaDir, { recursive: true })
  writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
  define(schemaDir, 'reviewers', 'Reviewers')

  if (!options.store) {
    const h = await signedInServer({ config: { schemaDir } })
    open.push(h)
    return { h, schemaDir, store: undefined }
  }

  const remote = temp('store')
  const store = storeIn(remote)
  await publishSchema(store, schemaDir)
  const h = await signedInServer({ config: { schemaStore: store, schemaCacheDir: temp('cache') } })
  open.push(h)
  return { h, schemaDir: remote, store }
}

interface ImportResult {
  dryRun: boolean
  classification: string
  action?: string
  materialised?: number
  findings: { code: string }[]
  state: { version: string; revision: string }
}

const aliases = async (h: Harness, alias: string) =>
  await new UserGroupRepository(h.server.db).byAlias(alias)

describe('asking what an import would do', () => {
  test('a GET reports the classification and changes nothing', async () => {
    const { h, schemaDir } = await site()
    define(schemaDir, 'authors', 'Authors')

    const asked = await h.json<ImportResult>(IMPORT)
    expect(asked.dryRun).toBe(true)
    expect(asked.classification).toBe('additive')
    // Nothing applied: the group is still absent from the database.
    expect(await aliases(h, 'authors')).toBeUndefined()
  })

  test('an unchanged directory is classified as nothing to do', async () => {
    const { h } = await site()
    expect((await h.json<ImportResult>(IMPORT)).classification).toBe('none')
  })
})

describe('importing', () => {
  test('a group added to the files appears in the database, with no restart', async () => {
    const { h, schemaDir } = await site()
    expect(await aliases(h, 'authors')).toBeUndefined()

    define(schemaDir, 'authors', 'Authors')
    const applied = await h.json<ImportResult>(IMPORT, { method: 'POST' })

    // The node's own watcher may take the file first, and then this finds nothing to do.
    expect(['applied', 'skipped-same']).toContain(applied.action ?? '')
    expect(await aliases(h, 'authors')).toBeDefined()
  })

  test('a change to an existing group is applied', async () => {
    const { h, schemaDir } = await site()
    define(schemaDir, 'reviewers', 'Senior reviewers')
    await h.json<ImportResult>(IMPORT, { method: 'POST' })
    expect((await aliases(h, 'reviewers'))?.name).toBe('Senior reviewers')
  })

  test('the node does not then judge itself behind and drain', async () => {
    const { h, schemaDir } = await site()
    writeFileSync(join(schemaDir, 'schema.ts'), schemaTs('1.1.0'))
    define(schemaDir, 'authors', 'Authors')

    const applied = await h.json<ImportResult>(IMPORT, { method: 'POST' })
    expect(applied.state.version).toBe('1.1.0')

    // `/health` reads the same nodeState the poller does; a stale one here would
    // take the node out of the load balancer straight after its own import.
    const health = await h.json<{ ok: boolean; readOnly: boolean }>('/health')
    expect(health.readOnly).toBe(false)
    expect(health.ok).toBe(true)
  })

  test('it needs a signed-in user, like every other plugin route', async () => {
    const { h } = await site()
    const anonymous = await h.server.fetch(
      new Request(`http://localhost${IMPORT}`, { method: 'POST' }),
    )
    expect(anonymous.status).toBe(401)
  })

  test('and Settings, because it applies type changes to the database', async () => {
    const { h } = await site()
    const writer = await signInAsGroup(h)
    // The dry run reads the pending schema, the POST applies it: both are the
    // authority every document-type write asks for.
    expect((await writer.call(IMPORT)).status).toBe(403)
    expect((await writer.call(IMPORT, { method: 'POST' })).status).toBe(403)
    expect((await h.call(IMPORT)).status).toBe(200)
  })
})

describe('with a shared store', () => {
  test('picks up what another node published, without a restart', async () => {
    const { h, schemaDir: remote, store } = await site({ store: true })
    expect(await aliases(h, 'authors')).toBeUndefined()

    // Another node writes a new group and publishes it.
    const elsewhere = temp('other-node')
    writeFileSync(join(elsewhere, 'schema.ts'), SCHEMA_TS)
    define(elsewhere, 'reviewers', 'Reviewers')
    define(elsewhere, 'authors', 'Authors')
    await publishSchema(store as SchemaStore, elsewhere)
    expect(remote).toBeTruthy()

    const applied = await h.json<ImportResult>(IMPORT, { method: 'POST' })
    expect(applied.materialised).toBe(3)
    expect(applied.action).toBe('applied')
    expect(await aliases(h, 'authors')).toBeDefined()
  })
})
