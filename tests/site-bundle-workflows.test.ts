/**
 * Story 689: a site's whole file carries its workflows once, so it imports with its integrity
 * intact; a replace writes the workflows the file carries, through Main's store, and keeps those
 * it does not.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readWorkflows } from '@crombolo/data'
import {
  type CromboloConfig,
  exportSite,
  extractTarball,
  installBundleContent,
  replaceSummary,
} from '@crombolo/server'
import { type ContentSet, loadBundle, planStreamedBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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
  const dir = mkdtempSync(join(process.cwd(), 'output', `site-bundle-workflows-${name}-`))
  dirs.push(dir)
  return dir
}

/** Written as a person writes one, which the database's own write-out would not reproduce. */
const workflow = (
  alias: string,
  name: string,
) => `import { workflow } from '@crombolo/crombolo/schema'

// ${name}, as the site wrote it.
export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { kinds: ['media'] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

const BRAND = 'components/workflows/brand.ts'
const LEGAL = 'components/workflows/legal.ts'

async function site(files: Record<string, string> = {}) {
  const root = temp('site')
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files })
  mkdirSync(join(root, 'components'), { recursive: true })
  const config: Partial<CromboloConfig> = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    stylesheetsDir: join(root, 'css'),
    scriptsDir: join(root, 'scripts'),
    publicDir: join(root, 'public'),
    schemaWritable: true,
  }
  const h = await signedInServer({ config })
  open.push(h)
  const names = async () =>
    (await readWorkflows(h.server.db)).map((stored) => stored.workflow.name).sort()
  return { h, root, config: h.server.config, db: h.server.db, names }
}

/** A site's whole file, unpacked. Before a second `site()`, which clears Postgres. */
async function exported(from: Awaited<ReturnType<typeof site>>) {
  const out = join(temp('out'), 'site.tgz')
  const result = await exportSite(from.db, from.config, { out })
  const dir = temp('unpacked')
  await extractTarball(out, dir)
  return { result, dir }
}

const install = (to: Awaited<ReturnType<typeof site>>, dir: string, replace?: 'replace') =>
  installBundleContent(to.db, to.config, {
    bundle: dir,
    backupTaken: true,
    firstContent: true,
    ...(replace ? { replace } : {}),
  })

describe(`a site's file carries its workflows whole (${dialectUnderTest}, story 689)`, () => {
  test('exported, it imports into another copy with them, integrity intact', async () => {
    const files = { [BRAND]: workflow('brand', 'Brand'), [LEGAL]: workflow('legal', 'Legal') }
    const a = await site(files)
    expect(await a.names()).toEqual(['Brand', 'Legal'])
    const { dir } = await exported(a)
    expect(loadBundle(dir).problems).toEqual([])
    const carried = loadBundle(dir).set?.manifest.carries?.components ?? []
    expect(carried.filter((path) => path.startsWith('components/workflows/'))).toEqual([
      BRAND,
      LEGAL,
    ])
    // Its own files, as written, never the database's write-out over them.
    expect(readFileSync(join(dir, BRAND), 'utf8')).toBe(files[BRAND])
    expect(readFileSync(join(a.root, BRAND), 'utf8')).toBe(files[BRAND])

    const b = await site()
    const installed = await install(b, dir)
    expect(installed.problems).toEqual([])
    expect(readFileSync(join(b.root, BRAND), 'utf8')).toBe(files[BRAND])
    expect(readFileSync(join(b.root, LEGAL), 'utf8')).toBe(files[LEGAL])
    expect(await b.names()).toEqual(['Brand', 'Legal'])
  })

  test('a site with no workflows exports and imports as before', async () => {
    const a = await site({ 'css/site.css': 'body { color: black; }\n' })
    const { dir } = await exported(a)
    expect(loadBundle(dir).problems).toEqual([])
    const b = await site()
    const installed = await install(b, dir, 'replace')
    expect(installed.problems).toEqual([])
    expect(readFileSync(join(b.root, 'css', 'site.css'), 'utf8')).toBe('body { color: black; }\n')
    expect(await b.names()).toEqual([])
  })

  test('a replace keeps the workflows its file does not carry', async () => {
    const a = await site({ [LEGAL]: workflow('legal', 'Legal') })
    const { dir } = await exported(a)
    const b = await site({ [BRAND]: workflow('brand', 'Brand') })
    const summary = await replaceSummary(
      b.db,
      loadBundle(dir).set as ContentSet,
      new Set(loadBundle(dir).set?.manifest.carries?.components ?? []),
      [{ section: 'components', dir: b.config.componentsDir }],
    )
    expect(summary.filesRemoved).toEqual([])
    const installed = await install(b, dir, 'replace')
    expect(installed.problems).toEqual([])
    expect(readFileSync(join(b.root, BRAND), 'utf8')).toBe(workflow('brand', 'Brand'))
    expect(existsSync(join(b.root, LEGAL))).toBe(true)
    expect(await b.names()).toEqual(['Brand', 'Legal'])
  })

  test('a replace writes a changed workflow its file carries, into the store', async () => {
    const a = await site({ [BRAND]: workflow('brand', 'Brand again') })
    const { dir } = await exported(a)
    const b = await site({ [BRAND]: workflow('brand', 'Brand') })
    expect(await b.names()).toEqual(['Brand'])
    const installed = await install(b, dir, 'replace')
    expect(installed.problems).toEqual([])
    expect(readFileSync(join(b.root, BRAND), 'utf8')).toBe(workflow('brand', 'Brand again'))
    expect(await b.names()).toEqual(['Brand again'])
  })
})

test('a file carried twice is refused as the bundle is planned (story 689)', () => {
  const set = {
    manifest: { blobs: [], bundleType: 'site' },
    nodes: [],
  } as unknown as ContentSet
  const twice = [
    { path: BRAND, text: 'a' },
    { path: BRAND, text: 'b' },
  ]
  expect(() => planStreamedBundle(set, new Map(), twice)).toThrow(`${BRAND} is carried twice`)
})
