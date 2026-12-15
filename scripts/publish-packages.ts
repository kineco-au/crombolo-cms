/**
 * Publishes the workspace to npm as one fixed-version set.
 *
 *   bun run scripts/publish-packages.ts --dry-run
 *   bun run scripts/publish-packages.ts --dry-run --pack-all   # every package, published or not
 *   bun run scripts/publish-packages.ts
 *
 * Packs with Bun, which substitutes `workspace:*` for the concrete version, then
 * uploads the tarball with npm, which is what signs provenance. A version the
 * registry already holds is skipped rather than failing the run, so a release
 * that only changes some packages does not need the set trimmed by hand.
 *
 * The sites in `sites/` marked `"distribute": true` are staged into the CLI's
 * `templates/` for the length of its pack, so they ship and nothing else does.
 * `@crombolo/delivery-client` is built to `dist/` and packed under a manifest
 * pointing there (`delivery-client.ts`); both are put back afterwards.
 *
 * `@crombolo/backoffice-dist` goes first, and the rest wait until npm serves it.
 *
 * A package that is a bundle (its `crombolo` field has an `id`) is signed in
 * GitHub Actions once packed, so the tarball on npm carries `provenance.json`
 * (story 060). A signature that cannot be made stops that package's publish.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeProvenance, signPath } from '@crombolo/server'
import { BUILT_PACKAGES, buildPackage, builtPackageManifest } from './built-package.ts'
import { CLI_MANIFEST, writeCliManifest } from './cli-manifest.ts'
import { buildDeliveryClient, builtManifest, DELIVERY_CLIENT } from './delivery-client.ts'
import {
  GENERATED,
  isBundlePackage,
  type Manifest,
  publishablePackages,
  publishOrder,
  ROOT,
  UMBRELLA,
  type WorkspacePackage,
} from './packages.ts'
import { declaredCompatibility, expectedCompatibility } from './release-compatibility.ts'
import { stageTemplates, unstage } from './sites.ts'

const REGISTRY = 'https://registry.npmjs.org'
const OUT = join(ROOT, 'output/packages')

/**
 * Copied beside each manifest while packing, then removed again. npm includes a
 * LICENSE automatically; NOTICE it does not, so it is placed explicitly — and in
 * every package rather than only the two that redistribute third-party material.
 * `@crombolo/crombolo` is what a site installs and what a downstream redistributor reads,
 * and a rule with no exceptions has nothing to drift.
 */
const LICENCE_FILES = ['LICENSE', 'NOTICE'] as const

/**
 * Story 480: the project is under Apache 2.0, but the backoffice package stays MIT, as the
 * Umbraco code it is made of is, and carries that licence as its own.
 */
const MIT_PACKAGES: Readonly<Record<string, string>> = {
  '@crombolo/backoffice-dist': 'packages/backoffice-dist/licenses/LICENSE-MIT',
}
export const licenceSource = (name: string, file: (typeof LICENCE_FILES)[number]) =>
  join(ROOT, file === 'LICENSE' ? (MIT_PACKAGES[name] ?? 'LICENSE') : file)

/** The package `crombolo init` reads its templates from. */
const CLI = '@crombolo/cli'

const run = async (command: string[], cwd: string, quiet = false) => {
  const proc = Bun.spawn(command, {
    cwd,
    // Packing the backoffice lists 15,000 files; the summary below says enough.
    stdout: quiet ? 'ignore' : 'inherit',
    stderr: 'inherit',
  })
  if ((await proc.exited) !== 0) throw new Error(`${command.join(' ')} exited ${proc.exitCode}`)
}

/** The manifest as packed, so what the registry will receive is what is checked. */
async function packedManifest(tarball: string): Promise<Manifest> {
  const proc = Bun.spawn(['tar', '-xzOf', tarball, 'package/package.json'], { stdout: 'pipe' })
  const text = await new Response(proc.stdout).text()
  if ((await proc.exited) !== 0) throw new Error(`Could not read ${tarball}`)
  return JSON.parse(text) as Manifest
}

async function publishedVersions(name: string): Promise<Set<string>> {
  const response = await fetch(`${REGISTRY}/${name.replace('/', '%2f')}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
  })
  if (response.status === 404) return new Set()
  if (!response.ok) throw new Error(`${REGISTRY} answered ${response.status} for ${name}`)
  const body = (await response.json()) as { versions?: Record<string, unknown> }
  return new Set(Object.keys(body.versions ?? {}))
}

/**
 * The largest package by far, which npm serves minutes after taking it. It goes first, and
 * nothing that depends on it is published until it can be installed.
 */
export const FIRST = '@crombolo/backoffice-dist'

/** The publish order with `FIRST` ahead of the rest; it depends on none of them. */
export function releaseOrder(packages: WorkspacePackage[]): WorkspacePackage[] {
  const ordered = publishOrder(packages)
  return [
    ...ordered.filter((pkg) => pkg.name === FIRST),
    ...ordered.filter((pkg) => pkg.name !== FIRST),
  ]
}

/** Whether npm lists this version and answers for its tarball, which can lag the listing. */
async function isServed(name: string, version: string): Promise<boolean> {
  const response = await fetch(`${REGISTRY}/${name.replace('/', '%2f')}/${version}`)
  if (!response.ok) return false
  const { dist } = (await response.json()) as { dist?: { tarball?: string } }
  return dist?.tarball !== undefined && (await fetch(dist.tarball, { method: 'HEAD' })).ok
}

/** Asks until `served` says yes, a failed ask counting as no; throws once the tries run out. */
export async function waitUntilServed(
  name: string,
  version: string,
  { served = isServed, tries = 45, everyMs = 20_000 } = {},
): Promise<void> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (await served(name, version).catch(() => false)) return
    if (attempt < tries) await Bun.sleep(everyMs)
  }
  throw new Error(
    `npm does not serve ${name}@${version} yet, so nothing after it was published. Run this again once it does.`,
  )
}

/** A missing generated artefact would publish a package that cannot boot. */
export function missingGenerated(packages: readonly WorkspacePackage[]): string[] {
  const missing: string[] = []
  for (const pkg of packages) {
    const artefact = GENERATED[pkg.name]
    if (artefact && !existsSync(join(pkg.dir, artefact)))
      missing.push(`${pkg.name} is missing ${artefact}`)
  }
  return missing
}

/**
 * A platform rolls a release under live nodes only when the umbrella declares it
 * `compatible`, so a declaration that disagrees with the migration plan is the
 * one mistake here that would break someone's site rather than this build.
 */
export function compatibilityProblem(packages: readonly WorkspacePackage[]): string | undefined {
  const umbrella = packages.find((pkg) => pkg.name === UMBRELLA)
  if (!umbrella) return undefined
  const declared = declaredCompatibility(umbrella.manifest)
  const expected = expectedCompatibility(umbrella.manifest.version)
  if (declared === expected) return undefined
  return (
    `crombolo@${umbrella.manifest.version} declares its migrations ${declared ?? 'nothing'}, ` +
    `but its migration plan makes it ${expected}. Run "bun run release:version ${umbrella.manifest.version}".`
  )
}

/**
 * Why a packed manifest is not the one this release means to publish: the wrong version,
 * a `workspace:` range left in, or a sibling pinned to a version other than this
 * release's. Bun resolves `workspace:*` from bun.lock, which `bun install` does not
 * refresh when a version changes, so the last means the lockfile is stale.
 */
export function packedProblem(
  name: string,
  version: string,
  packed: Manifest,
  versions: ReadonlyMap<string, string>,
): string | undefined {
  if (packed.version !== version) return `${name} packed as ${packed.version}`
  for (const [dependency, range] of Object.entries(packed.dependencies ?? {})) {
    if (range.startsWith('workspace:')) return `${name} kept a workspace range for ${dependency}`
    const expected = versions.get(dependency)
    if (expected && range !== expected)
      return (
        `${name} depends on ${dependency}@${range}, but this release publishes ${expected}. ` +
        'Run "bun run release:version <version>" to bring bun.lock into line.'
      )
  }
  return undefined
}

if (import.meta.main) {
  const args = Bun.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  // What this checkout holds, whether or not the registry has its version: the image's own
  // packages (`image-context.ts`), which after a release are all on the registry already.
  const packAll = args.includes('--pack-all')
  if (packAll && !dryRun) {
    console.error('--pack-all packs only: run it with --dry-run.')
    process.exit(2)
  }
  const tagIndex = args.indexOf('--tag')
  const tag = (tagIndex === -1 ? undefined : args[tagIndex + 1]) ?? 'latest'
  // Provenance is signed from the CI identity; npm refuses it anywhere else.
  const provenance = Boolean(Bun.env.GITHUB_ACTIONS)

  const packages = releaseOrder(publishablePackages())
  const versions = new Map(packages.map((pkg) => [pkg.name, pkg.manifest.version]))
  const missing = missingGenerated(packages)
  if (missing.length > 0)
    throw new Error(
      `${missing.join('\n')}\nRun "bun run generate:types" and "bun run vendor:backoffice" first.`,
    )
  const incompatible = compatibilityProblem(packages)
  if (incompatible) throw new Error(incompatible)

  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })

  const published: string[] = []
  const skipped: string[] = []

  for (const pkg of packages) {
    const { name, version } = pkg.manifest
    if (!packAll && (await publishedVersions(name)).has(version)) {
      console.log(`skip     ${name}@${version} (already on the registry)`)
      skipped.push(`${name}@${version}`)
      if (name === FIRST && !dryRun) await waitUntilServed(name, version)
      continue
    }

    for (const file of LICENCE_FILES) copyFileSync(licenceSource(name, file), join(pkg.dir, file))
    const templates = join(pkg.dir, 'templates')
    const staged = name === CLI ? stageTemplates(templates) : []
    if (name === CLI) await writeCliManifest()
    const manifestFile = join(pkg.dir, 'package.json')
    const sourceManifest = readFileSync(manifestFile, 'utf8')

    try {
      if (name === DELIVERY_CLIENT) {
        await buildDeliveryClient(pkg.dir)
        writeFileSync(manifestFile, `${JSON.stringify(builtManifest(pkg.manifest), null, 2)}\n`)
      }
      if (BUILT_PACKAGES.has(name)) {
        await buildPackage(pkg.dir)
        writeFileSync(
          manifestFile,
          `${JSON.stringify(builtPackageManifest(pkg.manifest), null, 2)}\n`,
        )
      }
      await run(['bun', 'pm', 'pack', '--destination', OUT], pkg.dir, true)
      const tarball = join(OUT, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)
      if (!existsSync(tarball)) throw new Error(`Expected ${tarball}`)

      const problem = packedProblem(name, version, await packedManifest(tarball), versions)
      if (problem) throw new Error(problem)

      if (isBundlePackage(pkg.manifest)) {
        if (!provenance || dryRun)
          console.log(`unsigned ${name}@${version} (signed in GitHub Actions)`)
        else {
          const signed = await signPath(tarball)
          console.log(
            `signed   ${name}@${version}: ${describeProvenance({ state: 'signed', source: signed.source })}`,
          )
        }
      }

      if (dryRun) {
        console.log(`packed   ${name}@${version}`)
      } else {
        await run(
          [
            'npm',
            'publish',
            tarball,
            '--access',
            'public',
            '--tag',
            tag,
            ...(provenance ? ['--provenance'] : []),
          ],
          ROOT,
        )
        console.log(`publish  ${name}@${version}`)
        if (name === FIRST) await waitUntilServed(name, version)
      }
      published.push(`${name}@${version}`)
    } finally {
      for (const file of LICENCE_FILES) rmSync(join(pkg.dir, file), { force: true })
      unstage(staged, templates)
      if (name === CLI) rmSync(CLI_MANIFEST, { force: true })
      if (name === DELIVERY_CLIENT || BUILT_PACKAGES.has(name)) {
        writeFileSync(manifestFile, sourceManifest)
        rmSync(join(pkg.dir, 'dist'), { recursive: true, force: true })
      }
    }
  }

  console.log(
    `\n${dryRun ? 'Packed' : 'Published'} ${published.length}, skipped ${skipped.length}, of ${packages.length} packages.`,
  )
}
