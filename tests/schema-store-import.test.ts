/**
 * Story 106: an imported schema reaches the schema store. With a store, the
 * schema directory is only a copy, so an import that writes schema there and not
 * to the store loses them at the next boot — and an import run from the CLI
 * must read the store's schema, not whatever local directory there is.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentCheck, contentImport } from '@crombolo/cli'
import { UserGroupRepository } from '@crombolo/data'
import {
  fileSystemMediaStore,
  installBundleContent,
  loadConfig,
  type SchemaStore,
  schemaStoreOver,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type ContentSet,
  exportBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const userGroup = (alias: string, name: string) =>
  `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = userGroup({ name: '${name}', icon: 'icon-users', sections: ['site'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`
const REVIEWERS = userGroup('reviewers', 'Reviewers')
const BROCHURE = userGroup('brochureEditors', 'Brochure editors')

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

const storeIn = (dir: string): SchemaStore => schemaStoreOver(fileSystemMediaStore(dir))

/** A store holding a schema with the reviewers group in it. */
function storeWithReviewers() {
  const remote = temp('store')
  mkdirSync(join(remote, 'user-groups'), { recursive: true })
  writeFileSync(join(remote, 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(remote, 'user-groups', 'reviewers.ts'), REVIEWERS)
  return remote
}

/** A site's package carrying the brochure editors' group, and no content. */
async function brochurePackage(h: Harness): Promise<string> {
  const { set } = await exportBundle(h.server.db, {
    roots: [],
    asGiven: [],
    descendants: false,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  })
  const sections: BundleFile[] = [{ path: 'schema/user-groups/brochureEditors.ts', text: BROCHURE }]
  const dir = temp('brochure-kit')
  for (const file of writeBundlePackage(
    writeBundle(set as ContentSet, undefined, sections, { bundleType: 'site' }),
    {
      name: '@acme/brochure',
      version: '1.0.0',
      id: 'acme-brochure',
      label: 'Brochure',
      peerRange: `^${VERSION}`,
      bundleType: 'site',
      private: true,
    },
  )) {
    const target = join(dir, file.path)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, file.bytes ?? (file.text as string))
  }
  return dir
}

describe(`an import with a schema store (${dialectUnderTest})`, () => {
  test('publishes the schema it brings, so it survives a restart', async () => {
    const remote = storeWithReviewers()
    const config = { schemaStore: storeIn(remote), schemaCacheDir: temp('cache') }
    const h = await signedInServer({ config })
    open.push(h)
    const result = await installBundleContent(h.server.db, h.server.config, {
      bundle: await brochurePackage(h),
      backupTaken: true,
      firstContent: true,
    })
    expect(result.problems).toEqual([])
    expect(await storeIn(remote).list()).toContain('user-groups/brochureEditors.ts')
    await h.db.close()
    open.pop()

    // A restart against the same store, with a cache of its own.
    const next = await signedInServer({
      config: { ...config, schemaCacheDir: temp('cache') },
      keepDatabase: true,
    })
    open.push(next)
    const groups = new UserGroupRepository(next.server.db)
    expect(await groups.byAlias('brochureEditors')).toBeDefined()
    expect(await groups.byAlias('reviewers')).toBeDefined()
  })

  test('the CLI reads the store, not an empty local directory', async () => {
    const remote = storeWithReviewers()
    const root = temp('site')
    const sqliteFile = join(root, 'site.sqlite')
    const settings = {
      siteDir: root,
      sqliteFile,
      schemaStore: storeIn(remote),
      schemaCacheDir: temp('cache'),
    }
    // The site as it runs: booted from the store, so the reviewers are in its database.
    const h = await signedInServer({ config: settings })
    const bundle = await brochurePackage(h)
    await h.db.close()

    // The CLI on a machine with an empty schema directory of its own.
    const emptyLocal = temp('schema')
    const cli = () => loadConfig({ ...settings, schemaDir: emptyLocal })
    const checked = await contentCheck(cli(), { bundle })
    // Against the store the new group is additive; against nothing, the reviewers
    // would read as removed.
    expect(checked.sections?.schema?.classification).toBe('additive')

    const imported = await contentImport(cli(), {
      bundle,
      backupTaken: true,
      firstContent: true,
    })
    expect(imported.problems).toEqual([])
    expect((await storeIn(remote).list()).sort()).toEqual([
      'schema.ts',
      'user-groups/brochureEditors.ts',
      'user-groups/reviewers.ts',
    ])
  }, 10_000)
})
