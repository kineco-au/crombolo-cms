/**
 * Sets one version across every published package, and the VERSION constant the
 * server reports. `@crombolo/backoffice-dist` moves with the rest, so every
 * release ships the client as it was built; the Umbraco release it vendors is
 * recorded in its `dist/VERSION`. The release notes' section for the version gets the line
 * naming the releases it is tried beside (story 601).
 *
 *   bun run scripts/version.ts 0.2.0
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  besideLine,
  besideVersions,
  publishedReleases,
  RELEASE_NOTES,
  withBesideLine,
} from './beside-versions.ts'
import { publishablePackages, ROOT, type WorkspacePackage, workspacePackages } from './packages.ts'
import {
  expectedCompatibility,
  UMBRELLA_MANIFEST,
  writeDeclaration,
} from './release-compatibility.ts'

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const PLUGIN_DIR = join(ROOT, 'packages/backoffice-host/plugin')

/**
 * Every `umbraco-package.json` the backoffice host contributes, at the root of the
 * plugin directory and one level down — the same shape `discoverManifests` reads,
 * including the generated `localizations/` one, so a bump needs no regeneration.
 */
export function backOfficeManifests(): string[] {
  const found: string[] = []
  const root = join(PLUGIN_DIR, 'umbraco-package.json')
  if (existsSync(root)) found.push(root)
  for (const entry of readdirSync(PLUGIN_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const nested = join(PLUGIN_DIR, entry.name, 'umbraco-package.json')
    if (existsSync(nested)) found.push(nested)
  }
  return found
}
/**
 * Every bundle package this repository commits: the published ones under
 * `packages/`, and the private content packages of the sites.
 * Each declares the core it is written for, and that range has to move with
 * the release or the next boot refuses every one of them.
 */
export function bundleManifests(): string[] {
  const found: string[] = []
  const add = (file: string) => {
    if (!existsSync(file)) return
    const json = JSON.parse(readFileSync(file, 'utf8')) as { crombolo?: { id?: string } }
    if (json.crombolo?.id) found.push(file)
  }
  for (const pkg of workspacePackages()) add(join(pkg.dir, 'package.json'))
  const sites = join(ROOT, 'sites')
  for (const site of existsSync(sites) ? readdirSync(sites) : []) {
    const bundles = join(sites, site, 'bundles')
    for (const entry of existsSync(bundles) ? readdirSync(bundles) : [])
      add(join(bundles, entry, 'package.json'))
  }
  return found
}
const PEER_RANGE = /("peerDependencies":\s*\{[^}]*"@crombolo\/crombolo":\s*)"[^"]*"/
const CONFIG = join(ROOT, 'packages/server/src/config.ts')
const VERSION_LINE = /^export const VERSION = '.*'$/m
const VERSION_FIELD = /^(\s*"version":\s*)"[^"]*"/m
const LOCK = join(ROOT, 'bun.lock')

/**
 * bun.lock holds each workspace package's version, and `bun install` will not
 * refresh it on its own — not even with --force. `bun pm pack` resolves
 * `workspace:*` from the lockfile, so skipping this would publish packages whose
 * siblings are pinned to the previous version.
 */
const lockPattern = (relative: string) =>
  new RegExp(`("${relative}":\\s*\\{\\s*"name":\\s*"[^"]*",\\s*"version":\\s*)"[^"]*"`)

export const isVersion = (value: string) => SEMVER.test(value)

/**
 * A manifest's `version` field set, rewritten as text rather than re-serialised so key
 * order and formatting stay exactly as committed and the diff is one line.
 */
export function withVersionField(source: string, version: string, file: string): string {
  if (!VERSION_FIELD.test(source)) throw new Error(`No version field in ${file}`)
  return source.replace(VERSION_FIELD, `$1"${version}"`)
}

/** bun.lock with each named workspace package's version set. */
export function withLockVersions(
  lock: string,
  changes: ReadonlyArray<{ relative: string; version: string }>,
): string {
  let next = lock
  for (const { relative, version } of changes) {
    const pattern = lockPattern(relative)
    if (!pattern.test(next)) throw new Error(`No ${relative} entry in bun.lock`)
    next = next.replace(pattern, `$1"${version}"`)
  }
  return next
}

/** A bundle's peer range on `@crombolo/crombolo`, moved to this release and later. */
export function withPeerRange(source: string, version: string, file: string): string {
  if (!PEER_RANGE.test(source))
    throw new Error(`${file} declares no peerDependencies["@crombolo/crombolo"]`)
  return source.replace(PEER_RANGE, `$1">=${version}"`)
}

/** The server's `VERSION` constant set. */
export function withVersionConstant(source: string, version: string, file: string): string {
  if (!VERSION_LINE.test(source)) throw new Error(`No VERSION constant in ${file}`)
  return source.replace(VERSION_LINE, `export const VERSION = '${version}'`)
}

function setVersion(version: string): void {
  const packages: WorkspacePackage[] = publishablePackages()
  for (const pkg of packages) {
    const file = join(pkg.dir, 'package.json')
    writeFileSync(file, withVersionField(readFileSync(file, 'utf8'), version, file))
    console.log(`${pkg.name} -> ${version}`)
  }

  writeFileSync(
    LOCK,
    withLockVersions(
      readFileSync(LOCK, 'utf8'),
      packages.map((pkg) => ({ relative: pkg.relative, version })),
    ),
  )
  console.log(
    `bun.lock -> ${packages.length} workspace ${packages.length === 1 ? 'entry' : 'entries'}`,
  )

  // Derived from the migration plan, so it can only say what the release does.
  const umbrella = readFileSync(UMBRELLA_MANIFEST, 'utf8')
  const compatibility = expectedCompatibility(version)
  writeFileSync(UMBRELLA_MANIFEST, writeDeclaration(umbrella, compatibility))
  console.log(`migrations in packages/crombolo/package.json -> ${compatibility}`)

  writeFileSync(CONFIG, withVersionConstant(readFileSync(CONFIG, 'utf8'), version, CONFIG))
  console.log(`VERSION in packages/server/src/config.ts -> ${version}`)

  // A starter bundle is content, which every later release reads: a site
  // scaffolded today must still start its own bundle after it upgrades.
  for (const file of bundleManifests()) {
    writeFileSync(file, withPeerRange(readFileSync(file, 'utf8'), version, file))
    console.log(`${relative(ROOT, file)} peer -> >=${version}`)
  }

  // The backoffice package manifests carry a version too, and the client reports
  // it in the manifest response — so leaving them behind means the editor tells
  // you it is running a version that was never released. They are not npm
  // packages, so `publishablePackages()` does not see them.
  for (const file of backOfficeManifests()) {
    writeFileSync(file, withVersionField(readFileSync(file, 'utf8'), version, file))
    console.log(`${relative(ROOT, file)} -> ${version}`)
  }
}

if (import.meta.main) {
  const version = Bun.argv.slice(2).find((arg) => !arg.startsWith('--'))
  if (!version) {
    console.error('Usage: bun run scripts/version.ts <version>')
    process.exit(1)
  }
  if (!isVersion(version)) {
    console.error(`"${version}" is not a semantic version`)
    process.exit(1)
  }
  setVersion(version)
  try {
    const line = besideLine(
      besideVersions(version, expectedCompatibility(version), await publishedReleases()),
    )
    const notes = withBesideLine(readFileSync(RELEASE_NOTES, 'utf8'), version, line)
    if (notes === undefined)
      console.log(`docs/release-notes.md has no v${version} yet: run this again once it has`)
    else {
      writeFileSync(RELEASE_NOTES, notes)
      console.log(`docs/release-notes.md -> ${line}`)
    }
  } catch (error) {
    console.error(`The releases it is tried beside were not noted: ${(error as Error).message}`)
    process.exit(1)
  }
}
