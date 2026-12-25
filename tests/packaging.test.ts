/**
 * Guards the published package set: one version across the workspace, metadata
 * npm needs, and entry points that exist. These are the mistakes that only show
 * up after a release, when the tarball is already on the registry.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { EXTENSION_KEYWORD } from '@crombolo/backoffice-host'
import { VERSION } from '@crombolo/server'
import {
  BACKOFFICE_DIST,
  lockedVersions,
  publishablePackages,
  publishOrder,
  ROOT,
  sharedVersion,
  UMBRELLA,
  workspacePackages,
} from '../scripts/packages.ts'
import { listSites } from '../scripts/sites.ts'

const REPOSITORY = 'git+https://github.com/kineco-au/crombolo-cms.git'
const packages = publishablePackages()

/** Published, but installed only by a site that wants it. */
const OPT_IN = new Set([
  '@crombolo/commerce-sample',
  '@crombolo/deepl',
  '@crombolo/delivery-client',
  '@crombolo/entra',
  '@crombolo/google-analytics',
  '@crombolo/next-integration',
  '@crombolo/plausible',
  '@crombolo/remote-conformance',
  '@crombolo/shopify',
  '@crombolo/simple-redirects',
  '@crombolo/translation-sample',
  '@crombolo/typesense',
])

/** Published bundles, which npm has to be able to find by keyword. */
const BUNDLES = new Set(['@crombolo/entra', '@crombolo/simple-redirects'])

/** A sibling package in an import or export specifier, subpath and all. */
const SIBLING_IMPORT = /from '(@crombolo\/[^']+)'/g

/**
 * The TypeScript a package ships, skipping generated output, vendored dist, and
 * the Next.js app the CLI writes into a new site, which is that site's code.
 */
function sourceFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (['node_modules', 'generated', 'dist', 'next-app'].includes(entry.name)) continue
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(path)
    }
  }
  walk(dir)
  return out
}

/** Every path an `exports` entry can point at, flattened. */
function entryPoints(pkg: (typeof packages)[number]): string[] {
  const targets = Object.values(pkg.manifest.exports ?? {}).flatMap((target) =>
    typeof target === 'string' ? [target] : Object.values(target),
  )
  return [...targets, ...Object.values(pkg.manifest.bin ?? {})]
}

describe('the published package set', () => {
  test('is the whole of packages/ bar nothing private', () => {
    expect(packages.map((pkg) => pkg.name)).toEqual([
      '@crombolo/api-delivery',
      '@crombolo/api-management',
      '@crombolo/auth',
      '@crombolo/backoffice-dist',
      '@crombolo/backoffice-host',
      '@crombolo/cli',
      '@crombolo/commerce-sample',
      '@crombolo/common',
      '@crombolo/content',
      '@crombolo/contracts',
      '@crombolo/core',
      '@crombolo/crombolo',
      '@crombolo/data',
      '@crombolo/deepl',
      '@crombolo/delivery-client',
      '@crombolo/entra',
      '@crombolo/extension',
      '@crombolo/google-analytics',
      '@crombolo/mcp',
      '@crombolo/next-integration',
      '@crombolo/plausible',
      '@crombolo/remote-conformance',
      '@crombolo/render',
      '@crombolo/schema',
      '@crombolo/server',
      '@crombolo/shopify',
      '@crombolo/simple-redirects',
      '@crombolo/transfer',
      '@crombolo/translation-sample',
      '@crombolo/typesense',
    ])
  })

  test('shares one version, the built back office included, so every release ships it as built', () => {
    const version = sharedVersion()
    for (const pkg of packages)
      expect([pkg.name, pkg.manifest.version]).toEqual([pkg.name, version])
  })

  test('agrees with bun.lock, which is what bun pack resolves siblings from', () => {
    const locked = lockedVersions()
    for (const pkg of packages) expect(locked.get(pkg.relative)).toBe(pkg.manifest.version)
  })

  test('is reachable from the crombolo package, so nothing ships orphaned', () => {
    const umbrella = packages.find((pkg) => pkg.name === '@crombolo/crombolo')
    const dependencies = Object.keys(umbrella?.manifest.dependencies ?? {})
    for (const pkg of packages) {
      if (pkg.name === '@crombolo/crombolo' || OPT_IN.has(pkg.name)) continue
      expect(dependencies).toContain(pkg.name)
    }
  })

  test('publishes every bundle under the keyword the marketplace searches', () => {
    // The `crombolo` field is what declares the extensions, but npm will not
    // index a custom field — only keywords — so a bundle without this one is
    // invisible in the Bundles section however correct the rest of it is
    // (`docs/bundles.md`).
    for (const name of BUNDLES) {
      const bundle = packages.find((pkg) => pkg.name === name)
      expect(bundle?.manifest.keywords ?? [], name).toContain(EXTENSION_KEYWORD)
    }
  })

  test('declares each bundle’s extensions where discovery reads them', () => {
    for (const name of BUNDLES) {
      const bundle = packages.find((pkg) => pkg.name === name)
      // Discovery reads `crombolo.extensions` from the dependency's own
      // manifest, and `files` has to carry whatever those point at.
      const field = bundle?.manifest.crombolo
      expect(field?.extensions ?? [], name).not.toBeEmpty()
      for (const extension of field?.extensions ?? []) {
        const asset =
          (extension as { element?: string; js?: string }).element ??
          (extension as { js?: string }).js
        if (!asset) continue
        expect(existsSync(join(bundle?.dir ?? '', asset)), `${name} ${asset}`).toBe(true)
        expect(bundle?.manifest.files ?? [], name).toContain(asset.split('/')[0] as string)
      }
    }
  })

  test('keeps an opt-in package out of every site that did not ask for it', () => {
    for (const pkg of packages) {
      if (OPT_IN.has(pkg.name)) continue
      for (const name of Object.keys(pkg.manifest.dependencies ?? {}))
        expect(OPT_IN.has(name), `${pkg.name} depends on ${name}`).toBe(false)
    }
  })

  test('keeps the writers of a site out of the main entry', () => {
    const main = readFileSync(join(ROOT, 'packages/crombolo/src/index.ts'), 'utf8')
    expect(main).not.toContain('./transfer.ts')
  })

  test('carries no cloud SDK: the assistant, its only user, left with story 179', () => {
    const cloud = packages.flatMap((pkg) =>
      Object.keys(pkg.manifest.dependencies ?? {})
        .filter((name) => name.startsWith('@aws-sdk/') || name.startsWith('@smithy/'))
        .map((name) => `${pkg.name}: ${name}`),
    )
    expect(cloud).toEqual([])
  })

  test('reports the shared version at runtime', () => {
    expect(VERSION).toBe(sharedVersion())
  })

  test('keeps the workspace root, the example site and every site unpublished', () => {
    const sites = listSites().map((site) => relative(ROOT, join(site.dir, 'package.json')))
    expect(sites.length).toBeGreaterThan(0)
    for (const file of ['package.json', 'apps/site/package.json', ...sites]) {
      const manifest = JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as { private?: boolean }
      expect(manifest.private).toBe(true)
    }
  })

  test('carries a licence and the third-party notice', () => {
    expect(readFileSync(join(ROOT, 'LICENSE'), 'utf8')).toContain('Apache License')
    expect(readFileSync(join(ROOT, 'NOTICE'), 'utf8')).toContain('Apache License, Version 2.0')
    // The backoffice package's own, which publishing places in it (story 480).
    expect(
      readFileSync(join(ROOT, 'packages/backoffice-dist/licenses/LICENSE-MIT'), 'utf8'),
    ).toStartWith('MIT License')
  })
})

describe('each published manifest', () => {
  for (const pkg of packages) {
    describe(pkg.name, () => {
      test('ships the third-party notice, which npm does not add for us', () => {
        // Every package, not only the ones that redistribute third-party
        // material: `@crombolo/crombolo` is what a site installs and what a downstream
        // redistributor reads. `publish-packages.ts` copies the file in while
        // packing, so the manifest has to list it or the copy is dropped.
        expect(pkg.manifest.files ?? []).toContain('NOTICE')
      })

      test('declares what npm and a reader need', () => {
        expect(pkg.manifest.description ?? '').not.toBe('')
        // Story 480: Apache 2.0, but the backoffice stays MIT, as the Umbraco code it is made of.
        expect(pkg.manifest.license).toBe(
          pkg.name === '@crombolo/backoffice-dist' ? 'MIT' : 'Apache-2.0',
        )
        expect(pkg.manifest.engines?.bun).toBe('>=1.3.0')
        expect(pkg.manifest.files ?? []).not.toBeEmpty()
      })

      test('points at its own directory in the repository', () => {
        expect(pkg.manifest.repository?.url).toBe(REPOSITORY)
        expect(pkg.manifest.repository?.directory).toBe(pkg.relative)
      })

      test('resolves every entry point on disk', () => {
        for (const target of entryPoints(pkg)) {
          expect(target.startsWith('./')).toBe(true)
          expect(existsSync(join(pkg.dir, target))).toBe(true)
        }
      })

      test('depends on siblings through the workspace protocol', () => {
        for (const [name, range] of Object.entries(pkg.manifest.dependencies ?? {}))
          if (name.startsWith('@crombolo/')) expect(range).toBe('workspace:*')
      })

      test('declares every sibling its source imports', () => {
        // An undeclared sibling still resolves here, and usually resolves for a
        // consumer too, because a hoisted `node_modules` happens to carry it.
        // That is luck, not a dependency: a stricter installer, or a release
        // that stops depending on the sibling for its own reasons, breaks the
        // package with nothing in its manifest to explain why.
        const declared = new Set(Object.keys(pkg.manifest.dependencies ?? {}))
        const imported = new Set<string>()
        for (const file of sourceFiles(pkg.dir))
          for (const match of readFileSync(file, 'utf8').matchAll(SIBLING_IMPORT)) {
            const [scope, name] = (match[1] as string).split('/')
            imported.add(`${scope}/${name}`)
          }
        // The umbrella is named only in code a package writes for a site, never
        // imported by a sibling: it depends on them, so the reverse is a cycle.
        for (const name of imported)
          if (name !== pkg.name && name !== UMBRELLA)
            expect([...declared], `${pkg.name} imports ${name}`).toContain(name)
      })
    })
  }
})

describe('publishOrder', () => {
  test('lists a dependency before every package that needs it', () => {
    const ordered = publishOrder(packages).map((pkg) => pkg.name)
    expect(ordered).toHaveLength(packages.length)
    for (const pkg of packages)
      for (const name of Object.keys(pkg.manifest.dependencies ?? {}))
        if (name.startsWith('@crombolo/'))
          expect(ordered.indexOf(name)).toBeLessThan(ordered.indexOf(pkg.name))
  })

  test('puts common and core first and the umbrella package last', () => {
    const ordered = publishOrder(packages).map((pkg) => pkg.name)
    // `common` depends on nothing, and `core` on it alone (story 210).
    expect(ordered.slice(0, 2)).toEqual(['@crombolo/common', '@crombolo/core'])
    expect(ordered.at(-1)).toBe('@crombolo/crombolo')
  })
})

describe('the generated artefacts a release needs', () => {
  test('are listed in the files of the packages that carry them', () => {
    const byName = new Map(workspacePackages().map((pkg) => [pkg.name, pkg]))
    expect(byName.get('@crombolo/contracts')?.manifest.files).toContain('generated')
    expect(byName.get(BACKOFFICE_DIST)?.manifest.files).toContain('dist')
    // The starter sites `crombolo init --template` writes, which are files
    // beside the code rather than anything a build step produces.
    expect(byName.get('@crombolo/cli')?.manifest.files).toContain('templates')
  })
})

describe('the release workflow', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8')

  test('names the run after the tag, so two releases are told apart', () => {
    // A push event is otherwise titled with the tagged commit's message, which
    // makes the Actions list read as whatever the last commit happened to say.
    expect(workflow).toMatch(/^run-name:.*github\.ref_name/m)
  })

  test('triggers only on a v tag, never a branch', () => {
    // Matched loosely on purpose: what matters is the trigger, not whether the
    // file was last formatted with single or double quotes.
    expect(workflow).toMatch(/tags:\s*\[\s*['"]v\*['"]\s*\]/)
    expect(workflow).not.toMatch(/^\s+branches:/m)
  })

  test('refuses a tag that disagrees with the package version', () => {
    // What stops `git tag v0.9.0` publishing 0.3.0 to the registry under the
    // wrong name — which cannot be taken back once uploaded.
    expect(workflow).toContain('GITHUB_REF_NAME#v')
    expect(workflow).toContain('does not match')
  })

  test('publishes only a commit CI passed as a release commit, and runs no tests itself', () => {
    // The load tests and the browser suite run in CI on a `--release` commit
    // (AGENTS.md, "Releasing"); the tag checks that run rather than repeating it.
    const publish = workflow.slice(workflow.indexOf('\n    publish:'))
    expect(publish).toMatch(/needs:\s*\[verified\]/)
    expect(workflow).toContain('bun run release:verify-ci')
    expect(workflow).not.toContain('workflows/ci.yml')
    expect(workflow).not.toContain('bun run test:')
    expect(workflow).toContain('bun run release:publish')
  })
})

describe('republishing the site about Crombolo', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8')
  const job = workflow.slice(workflow.indexOf('brochureware:'))

  test('runs after the registry publish, not beside it', () => {
    // A site republished from a release that then failed to publish would be
    // running content for a version nobody can install.
    expect(job).toMatch(/needs:\s*publish/)
    expect(job).toContain('bun run brochureware:publish')
  })

  test('is gated on a variable, so a lost secret cannot look like "not set up yet"', () => {
    // Keyed off secret-absence instead, a rotated or deleted token would skip
    // silently and the site would quietly stop being republished — which is the
    // chore this job exists to remove.
    expect(job).toMatch(/if:.*vars\.BROCHUREWARE_PUBLISH == 'enabled'/)
    expect(job).not.toMatch(/if:.*secrets\./)
  })

  test('carries the token as a secret and nothing else as one', () => {
    // Repository variables are readable by anyone who can see the repository, so
    // the deploy token is the one value that cannot be one.
    expect(job).toMatch(
      /CROMBOLO_PLATFORM_TOKEN:\s*\$\{\{\s*secrets\.CROMBOLO_PLATFORM_TOKEN\s*\}\}/,
    )
    expect(job).not.toMatch(/vars\.CROMBOLO_PLATFORM_TOKEN/)
  })

  test('publishes to preview, never straight to production', () => {
    // Decided deliberately: the live marketing site is promoted by hand once
    // somebody has looked at it.
    expect(job).toMatch(
      /CROMBOLO_PLATFORM_ENVIRONMENT:\s*\$\{\{\s*vars\.CROMBOLO_PLATFORM_PREVIEW\s*\}\}/,
    )
    expect(job).not.toMatch(/CROMBOLO_PLATFORM_PRODUCTION/)
  })
})

describe('every image a template redistributes', () => {
  /** The binaries in a site's seed media, which ship inside `@crombolo/cli` (story 164). */
  const images = (dir: string): string[] =>
    existsSync(dir)
      ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) =>
          /\.(jpg|jpeg|png|gif|webp|avif|svg)$/i.test(file),
        )
      : []

  test('has a row in its site’s CREDITS.md', () => {
    // `crombolo init --template` copies these onto someone else's machine, so they
    // are redistributed and each one needs a recorded source. Unattributed is the
    // kind of thing only ever noticed years later, so it is a test rather than a
    // convention. Every site, not only the distributed ones: flipping
    // `distribute` should not be what reveals an unattributed photograph.
    for (const site of listSites()) {
      const found = images(join(site.dir, 'content', 'media'))
      if (found.length === 0) continue
      const credits = join(site.dir, 'CREDITS.md')
      expect([site.id, existsSync(credits)]).toEqual([site.id, true])
      const text = readFileSync(credits, 'utf8')
      for (const image of found)
        expect([image, text.includes(basename(image))]).toEqual([image, true])
    }
  })
})
