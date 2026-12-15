/**
 * The release tooling's own checks: the version bump's rewrites, read against the files
 * this repository commits, so a manifest or lockfile entry the bump would miss fails here
 * rather than at a release; what the publish refuses to send; and how the signature check
 * after a release waits for a bundle and reports one that is not signed.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishablePackages, ROOT, type WorkspacePackage } from '../scripts/packages.ts'
import {
  compatibilityProblem,
  FIRST,
  licenceSource,
  missingGenerated,
  packedProblem,
  releaseOrder,
  waitUntilServed,
} from '../scripts/publish-packages.ts'
import { check, repositoryFrom } from '../scripts/release-verify-signatures.ts'
import {
  backOfficeManifests,
  bundleManifests,
  isVersion,
  withLockVersions,
  withPeerRange,
  withVersionConstant,
  withVersionField,
} from '../scripts/version.ts'

const NEXT = '9.8.7'
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** The lines that differ between two texts of the same length in lines. */
const changedLines = (before: string, after: string) => {
  const a = before.split('\n')
  const b = after.split('\n')
  expect(b).toHaveLength(a.length)
  return b.filter((line, index) => line !== a[index])
}

describe('the version bump', () => {
  test('takes a semantic version, pre-release and all, and nothing else', () => {
    for (const ok of ['0.99.3', '1.0.0', '1.2.3-rc.1']) expect(isVersion(ok)).toBe(true)
    for (const bad of ['v1.2.3', '1.2', '1.2.3.4', 'latest', '']) expect(isVersion(bad)).toBe(false)
  })

  test('moves every published package by one line, leaving the rest as committed', () => {
    const packages = publishablePackages()
    expect(packages.length).toBeGreaterThan(5)
    for (const pkg of packages) {
      const file = join(pkg.dir, 'package.json')
      const source = readFileSync(file, 'utf8')
      const changed = changedLines(source, withVersionField(source, NEXT, file))
      expect(changed).toEqual([`  "version": "${NEXT}",`])
    }
  })

  test('finds each of them in bun.lock, and only their entries move', () => {
    const lock = readFileSync(join(ROOT, 'bun.lock'), 'utf8')
    const packages = publishablePackages()
    const changed = changedLines(
      lock,
      withLockVersions(
        lock,
        packages.map((pkg) => ({ relative: pkg.relative, version: NEXT })),
      ),
    )
    expect(changed).toHaveLength(packages.length)
    for (const line of changed) expect(line).toContain(`"version": "${NEXT}"`)
    expect(() => withLockVersions(lock, [{ relative: 'packages/nowhere', version: NEXT }])).toThrow(
      'No packages/nowhere entry in bun.lock',
    )
  })

  test('moves every bundle’s peer range on the core to this release and later', () => {
    const files = bundleManifests()
    expect(files.some((file) => file.includes('/sites/'))).toBe(true)
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const changed = changedLines(source, withPeerRange(source, NEXT, file))
      expect(changed).toHaveLength(1)
      expect(changed[0]).toContain(`"@crombolo/crombolo": ">=${NEXT}"`)
    }
    expect(() => withPeerRange('{ "name": "x" }', NEXT, 'x/package.json')).toThrow(
      'x/package.json declares no peerDependencies["@crombolo/crombolo"]',
    )
  })

  test('moves the back office manifests and the server’s VERSION constant', () => {
    const manifests = backOfficeManifests()
    expect(manifests.length).toBeGreaterThan(1)
    for (const file of manifests) {
      const source = readFileSync(file, 'utf8')
      expect(changedLines(source, withVersionField(source, NEXT, file))).toHaveLength(1)
    }
    const config = join(ROOT, 'packages/server/src/config.ts')
    const source = readFileSync(config, 'utf8')
    expect(changedLines(source, withVersionConstant(source, NEXT, config))).toEqual([
      `export const VERSION = '${NEXT}'`,
    ])
    expect(() => withVersionConstant('export const NAME = 1', NEXT, 'c.ts')).toThrow(
      'No VERSION constant in c.ts',
    )
    expect(() => withVersionField('{}', NEXT, 'p.json')).toThrow('No version field in p.json')
  })
})

const pkg = (name: string, dir: string, manifest: Record<string, unknown> = {}) =>
  ({ name, dir, relative: name, manifest: { name, version: '1.0.0', ...manifest } }) as never

describe('the publish', () => {
  const versions = new Map([
    ['@crombolo/core', '1.0.0'],
    ['@crombolo/data', '1.0.0'],
  ])

  test('takes a packed manifest that pins its siblings to this release', () => {
    expect(
      packedProblem(
        '@crombolo/server',
        '1.0.0',
        {
          name: '@crombolo/server',
          version: '1.0.0',
          dependencies: { '@crombolo/core': '1.0.0', zod: '^4.0.0' },
        } as never,
        versions,
      ),
    ).toBeUndefined()
  })

  test('refuses one packed at another version, with a workspace range, or from a stale lockfile', () => {
    const packed = (version: string, dependencies: Record<string, string>) =>
      ({ name: '@crombolo/server', version, dependencies }) as never
    expect(packedProblem('@crombolo/server', '1.0.0', packed('0.9.0', {}), versions)).toBe(
      '@crombolo/server packed as 0.9.0',
    )
    expect(
      packedProblem(
        '@crombolo/server',
        '1.0.0',
        packed('1.0.0', { '@crombolo/data': 'workspace:*' }),
        versions,
      ),
    ).toBe('@crombolo/server kept a workspace range for @crombolo/data')
    expect(
      packedProblem(
        '@crombolo/server',
        '1.0.0',
        packed('1.0.0', { '@crombolo/core': '0.9.0' }),
        versions,
      ),
    ).toContain('depends on @crombolo/core@0.9.0, but this release publishes 1.0.0')
  })

  test('says which package is missing a generated file it cannot boot without', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-publish-'))
    dirs.push(dir)
    const contracts = join(dir, 'contracts')
    mkdirSync(join(contracts, 'generated'), { recursive: true })
    expect(missingGenerated([pkg('@crombolo/contracts', contracts)])).toEqual([
      '@crombolo/contracts is missing generated/management-api.d.ts',
    ])
    writeFileSync(join(contracts, 'generated', 'management-api.d.ts'), '')
    expect(
      missingGenerated([pkg('@crombolo/contracts', contracts), pkg('@crombolo/core', dir)]),
    ).toEqual([])
  })

  test('the umbrella in this checkout declares what its migration plan makes it', () => {
    const packages: WorkspacePackage[] = publishablePackages()
    expect(compatibilityProblem(packages)).toBeUndefined()
    const umbrella = packages.find((p) => p.name === '@crombolo/crombolo') as WorkspacePackage
    const mislabelled = { ...umbrella, manifest: { ...umbrella.manifest, crombolo: undefined } }
    expect(compatibilityProblem([mislabelled as WorkspacePackage])).toContain(
      'declares its migrations nothing',
    )
  })

  test('the back office goes first and depends on no other package, the rest still in order', () => {
    const packages = publishablePackages()
    const names = releaseOrder(packages).map((p) => p.name)
    expect(names[0]).toBe(FIRST)
    expect(names.toSorted()).toEqual(packages.map((p) => p.name).toSorted())
    for (const { name, manifest } of packages)
      for (const dependency of Object.keys(manifest.dependencies ?? {}))
        if (names.includes(dependency))
          expect([name, names.indexOf(dependency) < names.indexOf(name)]).toEqual([name, true])
  })

  test('waits until npm serves a package, through a failed ask, and gives up saying so', async () => {
    const answers = [false, 'down', true]
    let asked = 0
    const served = async () => {
      const answer = answers[asked++]
      if (answer === 'down') throw new Error('no answer')
      return answer === true
    }
    await waitUntilServed(FIRST, '1.0.0', { served, everyMs: 0 })
    expect(asked).toBe(3)
    expect(
      waitUntilServed(FIRST, '1.0.0', { served: async () => false, tries: 2, everyMs: 0 }),
    ).rejects.toThrow('nothing after it was published')
  })

  test('the back office ships under MIT, every other package under the project’s licence', () => {
    expect(licenceSource('@crombolo/backoffice-dist', 'LICENSE')).toBe(
      join(ROOT, 'packages/backoffice-dist/licenses/LICENSE-MIT'),
    )
    expect(licenceSource('@crombolo/server', 'LICENSE')).toBe(join(ROOT, 'LICENSE'))
    expect(licenceSource('@crombolo/backoffice-dist', 'NOTICE')).toBe(join(ROOT, 'NOTICE'))
  })
})

describe('the signature check after a release', () => {
  test('reads the repository from an HTTPS or an SSH remote', () => {
    expect(repositoryFrom('https://github.com/owner/repo.git\n')).toBe('owner/repo')
    expect(repositoryFrom('git@github.com:owner/repo.git')).toBe('owner/repo')
    expect(repositoryFrom('https://github.com/owner/repo')).toBe('owner/repo')
    expect(() => repositoryFrom('')).toThrow('Cannot tell the GitHub repository from origin (none)')
  })

  test('waits for a bundle that has not appeared, then gives the last reason', async () => {
    let calls = 0
    const problem = await check(
      '@crombolo/x@1.0.0',
      () => {
        calls++
        throw new Error('the registry has no @crombolo/x@1.0.0 yet')
      },
      'owner/repo',
      'v1.0.0',
      { attempts: 3, waitMs: 1 },
    )
    expect(calls).toBe(3)
    expect(problem).toBe('@crombolo/x@1.0.0: the registry has no @crombolo/x@1.0.0 yet')
  })

  test('refuses a bundle that arrives unsigned, once it has arrived', async () => {
    let calls = 0
    const problem = await check(
      '@crombolo/x@1.0.0',
      (into) => {
        if (++calls === 1) throw new Error('not yet')
        const dir = join(into, 'package')
        mkdirSync(dir)
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({ name: '@crombolo/x', version: '1.0.0' }),
        )
        return dir
      },
      'owner/repo',
      'v1.0.0',
      { attempts: 5, waitMs: 1 },
    )
    expect(calls).toBe(2)
    expect(problem).toContain('@crombolo/x@1.0.0: this site takes only signed bundles')
  })
})
