/**
 * The supported API (story 173): what `@crombolo/crombolo`'s entry points
 * export, held to a committed snapshot; who may import what; and an outside
 * consumer that uses nothing else. `docs/api.md`.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  currentSurface,
  readSurface,
  SNAPSHOT,
  type Surface,
  surfaceChanges,
  UMBRELLA,
} from '../scripts/api-surface.ts'
import { ROOT } from '../scripts/packages.ts'
import { GREETINGS_ID, greetings } from './fixtures/consumers/bundle.ts'
import config from './fixtures/consumers/crombolo.config.ts'
import { hostConfig, signatureCheck, vet } from './fixtures/consumers/host.ts'
import { siteDeclaring } from './support/bundles.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'

const open: Harness[] = []
afterAll(async () => {
  for (const h of open) await h.db.close()
})

const snapshot = () => JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Surface
const bare = (name: string) => name.replace(/^type /, '')

describe('the supported surface', () => {
  test('is what the snapshot says, with no wildcard exports', () => {
    const { surface, problems } = currentSurface()
    expect(problems).toEqual([])
    expect(surface, 'a deliberate change runs `bun run generate`').toEqual(snapshot())
  })

  test('says each name added, removed or marked (story 798)', () => {
    const before: Surface = {
      a: { names: ['kept', 'type Gone', 'was'], deprecated: ['was'] },
      old: { names: ['x'], deprecated: [] },
    }
    const after: Surface = {
      a: { names: ['kept', 'type New', 'was'], deprecated: [], mayChange: ['kept'] },
    }
    expect(surfaceChanges(before, after)).toEqual([
      '+ a: type New',
      '- a: type Gone',
      '~ a: was is no longer @deprecated',
      '~ a: kept is now @mayChange',
      '- old, the whole entry point',
      '- old: x',
    ])
    expect(surfaceChanges(after, after)).toEqual([])
  })

  test('marks what may change in a minor release (story 785)', () => {
    const { names, mayChange } = readSurface(join(UMBRELLA, 'src', 'publishing.ts')).surface
    expect(mayChange).toEqual(names.map((n) => n.replace(/^type /, '')))
    expect(mayChange).toContain('publishWorkspace')
    expect(mayChange).toHaveLength(15)
    expect(readSurface(join(UMBRELLA, 'src', 'workspace.ts')).surface.mayChange).toBeUndefined()
  })

  test('is exposed through the agreed entry points and no others', () => {
    const manifest = JSON.parse(readFileSync(join(UMBRELLA, 'package.json'), 'utf8')) as {
      exports: Record<string, string>
    }
    expect(Object.keys(manifest.exports).sort()).toEqual(
      [
        '.',
        './bundle',
        './schema',
        './content',
        './transfer',
        './host',
        './branding',
        './publishing',
        './workspace',
        './navigation',
        './headers',
        './server',
        './testing',
        './middleware',
        './routes',
        './islands-react',
        './client',
        './jsx-runtime',
        './jsx-dev-runtime',
        './loose/jsx-runtime',
        './loose/jsx-dev-runtime',
      ].sort(),
    )
  })

  test('keeps every deprecated root name working, and offers it where it moved', async () => {
    const surface = snapshot()
    const root = surface['@crombolo/crombolo']
    const moved = new Set(
      [
        ...(surface['@crombolo/crombolo/bundle']?.names ?? []),
        ...(surface['@crombolo/crombolo/host']?.names ?? []),
      ].map(bare),
    )
    const module = (await import('@crombolo/crombolo')) as Record<string, unknown>
    const values = new Set((root?.names ?? []).filter((n) => !n.startsWith('type ')))
    for (const name of root?.deprecated ?? []) {
      expect(moved.has(name), name).toBe(true)
      if (values.has(name)) expect(module[name], name).toBeDefined()
    }
  })

  test('each entry point resolves, with the values the snapshot names', async () => {
    for (const [entry, { names }] of Object.entries(snapshot())) {
      const module = (await import(entry)) as Record<string, unknown>
      for (const name of names.filter((n) => !n.startsWith('type ')))
        expect(module[name], `${entry} ${name}`).toBeDefined()
    }
  })
})

/** Supported entry points, and the bundle packages a site wires. */
const ALLOWED = new Set([
  '@crombolo/crombolo',
  '@crombolo/crombolo/bundle',
  '@crombolo/crombolo/transfer',
  '@crombolo/crombolo/schema',
  '@crombolo/crombolo/content',
  '@crombolo/crombolo/host',
  '@crombolo/crombolo/branding',
  '@crombolo/crombolo/navigation',
  '@crombolo/crombolo/headers',
  '@crombolo/crombolo/server',
  '@crombolo/crombolo/middleware',
  '@crombolo/crombolo/routes',
  '@crombolo/crombolo/islands-react',
  '@crombolo/crombolo/client',
  '@crombolo/common',
  '@crombolo/extension',
  '@crombolo/crombolo/jsx-runtime',
  '@crombolo/crombolo/jsx-dev-runtime',
  '@crombolo/simple-redirects',
  '@crombolo/entra',
  // Supported in their own right (docs/api.md), for a site's Next.js front end.
  '@crombolo/delivery-client',
  '@crombolo/next-integration',
  '@crombolo/next-integration/cache-15',
  '@crombolo/next-integration/cache-16',
  '@crombolo/next-integration/client',
  '@crombolo/next-integration/components',
  '@crombolo/next-integration/image-loader',
  '@crombolo/next-integration/middleware',
  '@crombolo/next-integration/route-handlers',
  // A site's shop (story 576): the sample, and Shopify.
  '@crombolo/commerce-sample',
  '@crombolo/shopify',
  // Site search by a Typesense server (story 596).
  '@crombolo/typesense',
  // A site's translation service (story 600): DeepL, and the sample.
  '@crombolo/deepl',
  '@crombolo/translation-sample',
  // A site's analytics tool: Plausible (story 602), and Google Analytics (story 625).
  '@crombolo/plausible',
  '@crombolo/google-analytics',
])

/** The code held to the boundary: first-party bundles, the sites, and the outside consumer. */
const BOUNDED = ['packages/simple-redirects', 'packages/entra', 'sites', 'tests/fixtures/consumers']

const SKIPPED = new Set(['node_modules', '.crombolo', 'output', 'logs', 'media', 'content'])

/** Source files under the bounded folders, never descending into installs, caches or output. */
function boundedFiles(): string[] {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) walk(path)
      } else if (/\.(ts|tsx|js)$/.test(entry.name)) found.push(relative(ROOT, path))
    }
  }
  for (const dir of BOUNDED) walk(join(ROOT, dir))
  return found
}

describe('the import boundary', () => {
  test('first-party bundles, sites and the outside consumer import only supported entry points', () => {
    const files = boundedFiles()
    // It looked where it should, rather than passing on an empty list.
    for (const expected of [
      'packages/simple-redirects/src/server/index.ts',
      'packages/entra/src/server/index.ts',
      'sites/starter/server.ts',
      'tests/fixtures/consumers/bundle.ts',
    ])
      expect(files).toContain(expected)
    const crossings: string[] = []
    for (const path of files) {
      const source = readFileSync(join(ROOT, path), 'utf8')
      for (const [, specifier] of source.matchAll(/from\s+['"](@crombolo\/[^'"]+)['"]/g))
        if (!ALLOWED.has(specifier as string)) crossings.push(`${path}: ${specifier}`)
    }
    expect(crossings).toEqual([])
  })

  test('first-party bundles declare no internal package as a dependency', () => {
    for (const pkg of ['simple-redirects', 'entra']) {
      const json = JSON.parse(
        readFileSync(join(ROOT, 'packages', pkg, 'package.json'), 'utf8'),
      ) as { dependencies?: Record<string, string> }
      // The extension SDK is supported, and what a bundle runs on (story 311).
      const internal = Object.keys(json.dependencies ?? {}).filter(
        (name) => name.startsWith('@crombolo/') && name !== '@crombolo/extension',
      )
      expect([pkg, internal]).toEqual([pkg, []])
    }
  })
})

describe('an outside consumer', () => {
  test('boots a site with its own bundle wired, through supported entry points only', async () => {
    const dir = siteDeclaring('api-consumer', {
      'greetings-bundle': {
        json: {
          crombolo: { id: GREETINGS_ID, server: 'greetings', permissions: {} },
        },
      },
    })
    expect(config.bundles?.map((b) => b.id)).toEqual([GREETINGS_ID])
    const h = await signedInServer({
      config: { siteDir: dir, componentsDir: join(dir, 'components'), bundles: [greetings()] },
    })
    open.push(h)
    const response = await h.call(`${BACKOFFICE}/crombolo/api/bundle/${GREETINGS_ID}/hello`)
    expect(response.status).toBe(200)
    expect(((await response.json()) as { hello: string }).hello).toBeTruthy()
  })

  test('a host builds a config and vets a package with the CMS’s own rules', () => {
    const dir = siteDeclaring('api-host', {})
    expect(hostConfig({ siteName: 'Hosted' }, dir).siteName).toBe('Hosted')
    expect(relative(ROOT, dir).startsWith('output')).toBe(true)
    const valid = {
      name: '@acme/greetings',
      version: '1.0.0',
      peerDependencies: { '@crombolo/crombolo': '>=0.1.0' },
      crombolo: {
        bundleType: 'extension',
        id: 'greetings',
        server: 'greetings',
        schemaVersion: 6,
        permissions: {},
      },
    }
    expect(vet(valid)).toEqual([])
    expect(vet({ ...valid, peerDependencies: { '@crombolo/crombolo': '<0.1.0' } })[0]).toContain(
      'is written for',
    )
  })

  test('a host checks a bundle’s signature with the CMS’s own rule (story 244)', async () => {
    const dir = siteDeclaring('api-host-signature', {})
    const unsigned = await signatureCheck(dir, { signatures: 'optional', sources: [] })
    expect(unsigned).toEqual({ line: 'Not signed', refused: undefined, retry: false })
    const required = await signatureCheck(dir, { signatures: 'required', sources: [] })
    expect(required.refused).toContain('takes only signed bundles')
    writeFileSync(
      join(dir, 'provenance.json'),
      '{ "format": 1, "digest": "sha256-0", "signature": {} }',
    )
    const tampered = await signatureCheck(dir, { signatures: 'optional', sources: [] })
    expect(tampered.line).toContain('changed since it was signed')
    expect(tampered.refused).toBeDefined()
  })
})
