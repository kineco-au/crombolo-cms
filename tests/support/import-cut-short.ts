/** An import of pages, components and code that is stopped partway, and what the site has of it (story 1322). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { atStopPoints, ObjectTypes, type StopPoint } from '@crombolo/core'
import { type Db, NodeRepository } from '@crombolo/data'
import { type CromboloConfig, installBundleContent, VERSION } from '@crombolo/server'
import { type BundleNode, exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { importsToFinish } from '../../packages/server/src/import-finish.ts'

/** What the site has first, and what the import writes over it or adds. */
export const OURS = {
  'components/parts/shown.tsx': 'export default () => <p>Ours</p>\n',
  'lib/changed.ts': 'export const at = "ours"\n',
}
const THEIRS = {
  'components/parts/shown.tsx': 'export default () => <p>Theirs</p>\n',
  'components/parts/brought.tsx': 'export default () => <p>Brought</p>\n',
  'lib/changed.ts': 'export const at = "theirs"\n',
  'lib/made.ts': 'export const made = true\n',
}
const PATHS = Object.keys(THEIRS) as Array<keyof typeof THEIRS>

export const filesOf = (root: string) =>
  Object.fromEntries(
    PATHS.map((path) => {
      const at = join(root, path)
      return [path, existsSync(at) ? readFileSync(at, 'utf8') : null]
    }),
  )
export const NONE_IN = Object.fromEntries(
  PATHS.map((path) => [path, (OURS as Record<string, string>)[path] ?? null]),
)
export const ALL_IN: Record<string, string> = { ...THEIRS }

/** A bundle of the site's pages as they are now, with the files it brings. */
export async function bundleOfNow(
  db: Db,
  brings: Readonly<Record<string, string>> = THEIRS,
  { whole = false, page }: { whole?: boolean; page?: BundleNode } = {},
): Promise<{ bundle: string; gone: () => void }> {
  const { set } = await exportBundle(db, {
    roots: (await new NodeRepository(db).roots(ObjectTypes.Document, 0, 100)).items,
    asGiven: [],
    descendants: true,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: 'source',
    nodeId: 'source',
  })
  if (page) set.nodes.push(page)
  if (whole) set.manifest.scope = 'site'
  const bundle = mkdtempSync(join(tmpdir(), 'crombolo-cut-short-'))
  const put = (path: string, bytes: Uint8Array | string) => {
    mkdirSync(dirname(join(bundle, path)), { recursive: true })
    writeFileSync(join(bundle, path), bytes)
    return join(bundle, path)
  }
  const isPublic = (path: string) => path.startsWith('public/')
  const all = Object.entries(brings)
  const files = all
    .filter(([path]) => !isPublic(path))
    .map(([path, text]) => ({
      path: path.startsWith('lib/') ? `code/${path}` : path.replace(/^css\//, 'styles/'),
      text,
    }))
  const open = all
    .filter(([path]) => isPublic(path))
    .map(([path, text]) => ({
      ...{ path, source: put(path, text), size: Buffer.byteLength(text) },
      sha256: new Bun.CryptoHasher('sha256').update(text).digest('hex'),
    }))
  for (const file of writeBundlePackage(writeBundle(set, undefined, files, { public: open }), {
    name: '@acme/cut',
    version: '1.0.0',
    id: 'acme-cut',
    label: 'Cut',
    peerRange: `^${VERSION}`,
    bundleType: 'site',
    private: true,
  }))
    if (!isPublic(file.path)) put(file.path, file.bytes ?? (file.text as string))
  return { bundle, gone: () => rmSync(bundle, { recursive: true, force: true }) }
}

export async function brought(
  db: Db,
  config: CromboloConfig,
  bundle: string,
  how: { replace?: 'replace' } = {},
): Promise<string> {
  const { runId, problems, check } = await installBundleContent(
    db,
    config,
    {
      ...{ bundle, installTemplates: true, installCode: true, replaceFiles: true },
      // Main takes no other straight into it, and keeps no draft of it (stories 1119 and 1121).
      ...{ resolveAll: 'take-bundle', backupTaken: true, firstContent: true, publish: true },
      ...how,
    },
    { vouchedBy: 'site' },
  )
  if (!runId) throw new Error([...problems, ...check.outstanding.map((f) => f.message)].join())
  return runId
}

/** The import killed the `nth` time it reaches `point`; answers its run, which is left to finish. */
export async function broughtPartway(
  db: Db,
  config: CromboloConfig,
  bundle: string,
  point: StopPoint = 'import:committed',
  nth = 1,
): Promise<string> {
  let times = 0
  const over = atStopPoints((at) => {
    if (at === point && ++times === nth) throw new Error('killed')
  })
  try {
    const run = await brought(db, config, bundle)
    throw new Error(`The import ${run} was not stopped.`)
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('killed')) throw error
  } finally {
    over()
  }
  const [left] = await importsToFinish(db)
  if (!left) throw new Error('It left nothing to finish.')
  return left.run
}
