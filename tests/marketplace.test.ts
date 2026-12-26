/**
 * The Packages section's marketplace over npm, and the runtime install.
 * docs/bundles.md.
 *
 * Nothing here reaches the network: the registry is a recorded response and the
 * installer is a stub, because what is being checked is the filtering rule, the
 * validation and what the user is told — not npm.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createExtensionRegistry } from '@crombolo/backoffice-host'
import { AuditLog } from '@crombolo/data'
import {
  bunInstaller,
  type ContentOutcome,
  createMarketplace,
  installCommand,
  isValidPackageName,
  isValidVersion,
  type PackageInstaller,
  VERSION,
} from '@crombolo/server'
import { toCurrentLayout } from './support/bundles.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
} from './support/harness.ts'
import { npmSearch } from './support/npm-search.ts'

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

const REGISTRY = 'https://registry.example'

/** A site whose node_modules can be written to mid-test, as an install would. */
function site(installed: Record<string, { declares: boolean }> = {}): string {
  const parent = join(import.meta.dir, '..', 'output')
  mkdirSync(parent, { recursive: true })
  const root = mkdtempSync(join(parent, 'marketplace-site-'))
  dirs.push(root)
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'a-site',
      dependencies: Object.fromEntries(Object.keys(installed).map((name) => [name, '^1.0.0'])),
    }),
  )
  for (const [name, options] of Object.entries(installed)) addPackage(root, name, options.declares)
  return root
}

/** A bundle id from a package name: `@acme/seo` is `acme-seo`. */
const idOf = (name: string) =>
  name
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 39)

/**
 * The manifest of a valid bundle, as a package.json or a packument version holds
 * it: a menu entry that runs no code, so it asks for no back-office code (story 320).
 */
const manifest = (name: string, version: string, field: Record<string, unknown> = {}) => ({
  name,
  version,
  peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
  crombolo: {
    id: idOf(name),
    bundleType: 'extension',
    schemaVersion: 6,
    extensions: [{ type: 'menuItem', alias: `${name}.m`, name, meta: { label: name } }],
    ...field,
  },
})

function addPackage(
  root: string,
  name: string,
  declares: boolean,
  version = '1.2.3',
  field: Record<string, unknown> = {},
): void {
  const dir = join(root, 'node_modules', name)
  mkdirSync(dir, { recursive: true })
  if (field.content) writeFileSync(join(dir, 'bundle.json'), '{}')
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(declares ? manifest(name, version, field) : { name, version }),
  )
  toCurrentLayout(dir)
}

const declare = (name: string) => ({
  name,
  version: '1.2.3',
  description: `${name} does a thing`,
  publisher: { username: 'someone' },
  links: { npm: `https://www.npmjs.com/package/${name}` },
})

/** A registry that answers a search and the packuments behind it. */
function registry(options: {
  hits: string[]
  declaring: string[]
  /** Hits whose manifest declares a server half. */
  server?: string[]
  /** More of a server half's `crombolo` field, by name. */
  field?: Record<string, Record<string, unknown>>
  /** Hits that are site packages, which a registry should never offer (story 306). */
  sitePackages?: string[]
  onSearch?: (text: string) => void
  fail?: boolean
  /** What a package is published with, in place of one of the two keywords. */
  published?: Record<string, { keywords?: string[]; description?: string; publisher?: string }>
  /** The status its search answers with. */
  refuses?: number
}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    if (options.fail) throw new Error('getaddrinfo ENOTFOUND registry.example')
    if (url.includes('/-/v1/search')) {
      const text = new URL(url).searchParams.get('text') ?? ''
      options.onSearch?.(text)
      if (options.refuses) return new Response('Refused', { status: options.refuses })
      return npmSearch(
        new URL(url),
        options.hits.map((name) => {
          const { publisher, ...given } = options.published?.[name] ?? {}
          return {
            ...declare(name),
            keywords: ['crombolo-extension'],
            ...given,
            ...(publisher ? { publisher: { username: publisher } } : {}),
          }
        }),
      )
    }
    const name = decodeURIComponent(url.slice(`${REGISTRY}/`.length))
    if (!options.hits.includes(name)) return new Response('Not Found', { status: 404 })
    const at = (version: string) =>
      options.sitePackages?.includes(name)
        ? { ...manifest(name, version, { bundleType: 'site' }), private: true }
        : options.declaring.includes(name)
          ? manifest(
              name,
              version,
              options.server?.includes(name)
                ? {
                    server: 'serve',
                    schemaVersion: 6,
                    permissions: { 'redirects.read': 'Lists the rules' },
                    ...options.field?.[name],
                  }
                : {},
            )
          : // Claims the field, but is no valid bundle: no id, no peer range.
            { name, version, crombolo: { extensions: [{ type: 'dashboard' }] } }
    return Response.json({
      'dist-tags': { latest: '1.2.3' },
      versions: { '1.0.0': at('1.0.0'), '1.2.3': at('1.2.3'), '2.0.0': at('2.0.0') },
    })
  }) as unknown as typeof fetch
}

const INSTALLABLE = ['@acme/seo', '@acme/kit', '@acme/tasks']

interface Call {
  action: string
  specifier: string
  siteDir: string
}

function marketplace(options: {
  root?: string
  hits?: string[]
  declaring?: string[]
  server?: string[]
  sitePackages?: string[]
  fail?: boolean
  published?: Parameters<typeof registry>[0]['published']
  refuses?: number
  calls?: Call[]
  installs?: (call: Call) => { ok: boolean; output: string }
  onSearch?: (text: string) => void
  applyContent?: (name: string) => Promise<ContentOutcome>
  applyContentOnInstall?: boolean
  runtimeInstalls?: boolean
  installsElsewhere?: { message: string; url?: string }
  grants?: Parameters<typeof createMarketplace>[0]['grants']
  field?: Record<string, Record<string, unknown>>
  componentsDir?: string
}) {
  const root = options.root ?? site()
  const extensions = createExtensionRegistry(root, { cache: false })
  const installer: PackageInstaller = async (action, specifier, siteDir) => {
    const call = { action, specifier, siteDir }
    options.calls?.push(call)
    return options.installs?.(call) ?? { ok: true, output: '' }
  }
  return {
    root,
    extensions,
    market: createMarketplace({
      registry: REGISTRY,
      keyword: 'crombolo-extension',
      marketplaceUrl: 'https://www.npmjs.com/search?q=keywords%3Acrombolo-extension',
      extensions,
      siteDir: root,
      grants: options.grants,
      componentsDir: options.componentsDir,
      fetch: registry({
        field: options.field,
        // The bundles the install cases use, unless a case says otherwise.
        hits: options.hits ?? INSTALLABLE,
        declaring: options.declaring ?? INSTALLABLE,
        server: options.server,
        sitePackages: options.sitePackages,
        fail: options.fail,
        published: options.published,
        refuses: options.refuses,
        onSearch: options.onSearch,
      }),
      install: installer,
      applyContent: options.applyContent,
      applyContentOnInstall: options.applyContentOnInstall,
      installs: options.runtimeInstalls,
      installsElsewhere: options.installsElsewhere,
    }),
  }
}

/** Refuses at once, so a test of the air-gapped case never waits on the network. */
const UNREACHABLE = 'http://127.0.0.1:9'

describe('searching the registry', () => {
  const names = async (market: ReturnType<typeof marketplace>['market'], query?: string) =>
    (await market.search(query)).items.map((item) => item.name)

  test('finds those with either keyword, and one with both once (story 872)', async () => {
    const seen: string[] = []
    const hits = ['@acme/new', '@acme/old', '@acme/both', '@acme/neither']
    const { market } = marketplace({
      hits,
      declaring: hits,
      published: {
        '@acme/old': { keywords: ['crombolo-bundle'] },
        '@acme/both': { keywords: ['crombolo-extension', 'crombolo-bundle'] },
        '@acme/neither': { keywords: ['cms'] },
      },
      onSearch: (text) => seen.push(text),
    })
    expect((await names(market)).sort()).toEqual(['@acme/both', '@acme/new', '@acme/old'])
    expect(seen.sort()).toEqual(['keywords:crombolo-bundle', 'keywords:crombolo-extension'])
    // Its own name finds one that carries neither.
    expect(await names(market, '@acme/neither')).toEqual(['@acme/neither'])
  })

  test('lists only those with the text in their name, description or publisher (story 872)', async () => {
    const hits = ['@acme/redirects', '@acme/seo', '@acme/kit']
    const { market } = marketplace({
      hits,
      declaring: hits,
      published: {
        '@acme/seo': { description: 'Titles, and Redirects too' },
        '@acme/kit': { description: 'Starter pages', publisher: 'northwind' },
      },
    })
    expect(await names(market, '  REDIRECTS ')).toEqual(['@acme/redirects', '@acme/seo'])
    expect(await names(market, 'northwind')).toEqual(['@acme/kit'])
    expect(await names(market, 'pages kit')).toEqual(['@acme/kit'])
    expect(await market.search('nothing like it')).toEqual({ items: [] })
    expect(await names(market, ' ')).toEqual(hits)
  })

  test('sends no search longer than npm takes, and finds a long name by itself (story 872)', async () => {
    const seen: string[] = []
    const long = `@acme/${'long-'.repeat(11)}name`
    const { market } = marketplace({
      hits: [long, '@acme/seo'],
      declaring: [long, '@acme/seo'],
      onSearch: (text) => seen.push(text),
    })
    expect(await names(market, long)).toEqual([long])
    expect(await market.search('a word '.repeat(40))).toEqual({ items: [] })
    expect(seen.every((text) => text.length <= 64)).toBe(true)
  })

  test('lists more than npm answers with at once (story 872)', async () => {
    const hits = Array.from({ length: 260 }, (_, index) => `@acme/kit-${index}`)
    const { market } = marketplace({ hits, declaring: hits })
    expect(await names(market)).toEqual(hits)
  })

  test('says when the registry refuses, and asks again the next time (story 872)', async () => {
    const seen: string[] = []
    const { market } = marketplace({
      hits: ['@acme/seo'],
      declaring: ['@acme/seo'],
      refuses: 500,
      onSearch: (text) => seen.push(text),
    })
    const problem = "npm couldn't be reached. Try again later."
    expect(await market.search(undefined)).toEqual({ items: [], problem })
    expect(await market.search('redirect rules')).toEqual({ items: [], problem })
    expect(seen).toHaveLength(4)
    // One named exactly is still found.
    expect(await market.search('@acme/seo')).toMatchObject({
      items: [{ name: '@acme/seo' }],
      problem,
    })
  })

  /** The keyword is a claim; a valid manifest is the thing itself. */
  test('offers only the hits whose packument is a valid bundle', async () => {
    const { market } = marketplace({
      hits: ['@acme/seo', '@squatter/keyword-only'],
      declaring: ['@acme/seo'],
    })
    const { items: found } = await market.search(undefined)
    expect(found.map((item) => item.name)).toEqual(['@acme/seo'])
    expect(found[0]?.carries).toEqual({ extensions: true, content: false, server: false })
    expect(found[0]?.description).toBe('@acme/seo does a thing')
    expect(found[0]?.publisher).toBe('someone')
  })

  test('marks what is already installed, with its version', async () => {
    const root = site({ '@acme/seo': { declares: true } })
    const { market } = marketplace({ root, hits: ['@acme/seo'], declaring: ['@acme/seo'] })
    const { items: found } = await market.search(undefined)
    expect(found[0]?.installedVersion).toBe('1.2.3')
  })

  test('an unreachable registry is an empty list that says so, not an error', async () => {
    const { market } = marketplace({ fail: true })
    expect(await market.search(undefined)).toEqual({
      items: [],
      problem: "npm couldn't be reached. Try again later.",
    })
  })

  test('ignores a hit whose name npm would not accept', async () => {
    const { market } = marketplace({ hits: ['../etc/passwd'], declaring: ['../etc/passwd'] })
    expect(await market.search(undefined)).toEqual({ items: [] })
  })

  test('names where to browse', () => {
    const { market } = marketplace({})
    expect(market.url()).toContain('keywords%3Acrombolo-extension')
  })
})

describe('listing what is installed', () => {
  test('lists the bundles and leaves plain dependencies out', async () => {
    const root = site({ '@acme/seo': { declares: true }, lodash: { declares: false } })
    const { market } = marketplace({ root })
    const items = await market.installed()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      packageName: '@acme/seo',
      version: '1.2.3',
      extensionCount: 1,
      carries: { extensions: true, content: false, server: false },
      wired: false,
      contentApplied: null,
      description: '',
      peerRange: `^${VERSION}`,
    })
  })
})

describe('installing', () => {
  test("runs bun add in the extension's own root and reports what to commit", async () => {
    const calls: Call[] = []
    const root = site()
    const { market } = marketplace({
      root,
      calls,
      installs: (call) => {
        // Stand in for what `bun add` would leave behind, in the extension's root.
        addPackage(call.siteDir, '@acme/seo', true, '2.0.0')
        writeFileSync(
          join(call.siteDir, 'package.json'),
          JSON.stringify({ name: 'a-root', dependencies: { '@acme/seo': '^2.0.0' } }),
        )
        expect(call.action).toBe('add')
        return { ok: true, output: 'installed' }
      },
    })

    const outcome = await market.install('@acme/seo', '2.0.0')
    // In the extension's own root, never the site's dependencies (story 326).
    expect(calls).toEqual([
      {
        action: 'add',
        specifier: '@acme/seo@2.0.0',
        siteDir: expect.stringContaining(join(root, 'extensions')),
      },
    ])
    expect(outcome.ok).toBe(true)
    // The exact dependency line the site now holds, which is what there is to commit.
    expect(outcome.dependency).toEqual({
      name: '@acme/seo',
      range: '^2.0.0',
      version: '2.0.0',
    })
    // The install is this node's until it is committed, and says so.
    expect(outcome.message).toContain('Commit extensions/acme-seo/ and crombolo.extensions.json')
  })

  test('a site that does not install at runtime refuses both ways, and says to deploy instead', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls, runtimeInstalls: false })
    const install = await market.install('@acme/seo', '2.0.0')
    expect(install.ok).toBe(false)
    expect(install.message).toContain('bun add @acme/seo')
    expect(install.message).toContain('deploy')
    const removal = await market.uninstall('@acme/seo')
    expect(removal.ok).toBe(false)
    expect(removal.message).toContain('bun remove @acme/seo')
    // Nothing reached bun on this node.
    expect(calls).toEqual([])
  })

  test('a host that installs elsewhere says where, in place of a deploy (story 181)', async () => {
    const { market } = marketplace({
      runtimeInstalls: false,
      installsElsewhere: {
        message: 'Bundles are added in your hosting dashboard.',
        url: 'https://host.example/bundles',
      },
    })
    const install = await market.install('@acme/seo', '2.0.0')
    expect(install.ok).toBe(false)
    expect(install.message).toBe(
      'Bundles are added in your hosting dashboard. https://host.example/bundles',
    )
    expect(install.message).not.toContain('bun add')
  })

  test('names the version it read when none is given (story 871)', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls })
    await market.install('@acme/seo', undefined)
    expect(calls[0]?.specifier).toBe('@acme/seo@1.2.3')
  })

  test('the next read sees it, because the install invalidates discovery', async () => {
    const root = site()
    const { market, extensions } = marketplace({
      root,
      installs: () => {
        addPackage(root, '@acme/seo', true)
        writeFileSync(
          join(root, 'package.json'),
          JSON.stringify({ name: 'a-site', dependencies: { '@acme/seo': '^1' } }),
        )
        return { ok: true, output: '' }
      },
    })
    expect(extensions.list()).toHaveLength(0)
    await market.install('@acme/seo', undefined)
    expect(extensions.list()).toHaveLength(1)
  })

  test('refuses a package that is not a bundle, without installing it', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls, hits: ['lodash'], declaring: [] })
    const outcome = await market.install('lodash', undefined)
    expect(outcome.ok).toBe(false)
    // Saying why, so its author knows what to change (story 320).
    expect(outcome.message).toContain('is not an extension this site takes')
    expect(outcome.message).toContain('"crombolo.bundleType"')
    expect(calls).toEqual([])
  })

  /** Stands in for `bun add` leaving a bundle that carries content behind. */
  const withContent = (root: string) => () => {
    addPackage(root, '@acme/kit', true, '1.2.3', { content: true })
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'a-site', dependencies: { '@acme/kit': '^1.0.0' } }),
    )
    return { ok: true, output: '' }
  }

  test('applies the content a bundle carries, straight after the install', async () => {
    const root = site()
    const applied: string[] = []
    const { market } = marketplace({
      root,
      installs: withContent(root),
      applyContent: async (name) => {
        applied.push(name)
        return { applied: true, runId: 'run-1', message: 'Its content was applied.' }
      },
    })
    const outcome = await market.install('@acme/kit', undefined)
    expect(applied).toEqual(['@acme/kit'])
    expect(outcome.content).toEqual({
      applied: true,
      runId: 'run-1',
      message: 'Its content was applied.',
    })
  })

  test('leaves the content alone when the install declines it', async () => {
    const root = site()
    const applied: string[] = []
    const { market } = marketplace({
      root,
      installs: withContent(root),
      applyContent: async (name) => {
        applied.push(name)
        return { applied: true, message: '' }
      },
    })
    const outcome = await market.install('@acme/kit', undefined, { applyContent: false })
    expect(applied).toEqual([])
    expect(outcome.content?.applied).toBe(false)
    expect(outcome.content?.message).toContain('crombolo extension install @acme/kit')
  })

  test('leaves the content alone when the site turns it off, whatever the request says', async () => {
    const root = site()
    const applied: string[] = []
    const { market } = marketplace({
      root,
      installs: withContent(root),
      applyContentOnInstall: false,
      applyContent: async (name) => {
        applied.push(name)
        return { applied: true, message: '' }
      },
    })
    const outcome = await market.install('@acme/kit', undefined, { applyContent: true })
    expect(applied).toEqual([])
    expect(outcome.content?.applied).toBe(false)
  })

  test('a refused content check leaves the dependency installed, and says why', async () => {
    const root = site()
    const { market } = marketplace({
      root,
      installs: withContent(root),
      applyContent: async () => ({ applied: false, message: 'Its content was not applied: no.' }),
    })
    const outcome = await market.install('@acme/kit', undefined)
    expect(outcome.ok).toBe(true)
    expect(outcome.dependency?.name).toBe('@acme/kit')
    expect(outcome.content).toEqual({ applied: false, message: 'Its content was not applied: no.' })
  })

  test('a content install that throws is reported, not raised', async () => {
    const root = site()
    const { market } = marketplace({
      root,
      installs: withContent(root),
      applyContent: async () => {
        throw new Error('backup required')
      },
    })
    const outcome = await market.install('@acme/kit', undefined)
    expect(outcome.ok).toBe(true)
    expect(outcome.content?.message).toContain('backup required')
  })

  test("reports the installer's own output when it fails", async () => {
    const { market } = marketplace({
      installs: () => ({ ok: false, output: 'error: EACCES: permission denied' }),
    })
    const outcome = await market.install('@acme/seo', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('EACCES')
  })

  test('refuses a name or version that is not npm-shaped, without running anything', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls })
    for (const name of ['../../etc/passwd', 'a; rm -rf /', '-D', '', 'UPPER'])
      expect((await market.install(name, undefined)).ok).toBe(false)
    for (const version of ['; rm -rf /', '--production', '`whoami`'])
      expect((await market.install('@acme/seo', version)).ok).toBe(false)
    expect(calls).toEqual([])
  })

  test('uninstalling runs bun remove', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls })
    const outcome = await market.uninstall('@acme/seo')
    expect(calls).toEqual([
      { action: 'remove', specifier: '@acme/seo', siteDir: expect.any(String) },
    ])
    expect(outcome.ok).toBe(true)
    expect(outcome.message).toContain('Commit the changed package.json')
  })

  test('uninstalling refuses a name npm would not accept', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls })
    expect((await market.uninstall('../../etc')).ok).toBe(false)
    expect(calls).toEqual([])
  })
})

describe('a bundle that runs code on the server (story 194)', () => {
  /** Stands in for `bun add` leaving a bundle behind, with a server half or not. */
  const leaves = (root: string, server: boolean) => () => {
    addPackage(
      root,
      '@acme/tasks',
      true,
      '1.2.3',
      server
        ? {
            server: 'serve',
            schemaVersion: 6,
            permissions: { 'redirects.read': 'Lists the rules' },
          }
        : {},
    )
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'a-site', dependencies: { '@acme/tasks': '^1.2.3' } }),
    )
    return { ok: true, output: '' }
  }

  test('is refused without a grant, and nothing is installed', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls, server: ['@acme/tasks'] })
    const outcome = await market.install('@acme/tasks', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.needsGrant).toBe(true)
    expect(outcome.message).toContain('asks for these permissions')
    expect(calls).toEqual([])
  })

  test('installs with the grant, and says when its code will run', async () => {
    const root = site()
    const calls: Call[] = []
    const { market } = marketplace({
      root,
      calls,
      server: ['@acme/tasks'],
      installs: leaves(root, true),
    })
    const outcome = await market.install('@acme/tasks', undefined, {
      isAdmin: true,
      grant: ['redirects.read'],
    })
    expect(outcome.ok).toBe(true)
    expect(calls.map((c) => c.action)).toEqual(['add'])
    expect(outcome.message).toEndWith(
      'to keep it across deployments. It takes effect when the site restarts.',
    )
  })

  test('says what it asks for and why, and installs only when exactly that is granted (stories 222, 308)', async () => {
    const root = site()
    const calls: Call[] = []
    const recorded: { id: string; by: string | null }[] = []
    const { market } = marketplace({
      root,
      calls,
      server: ['@acme/tasks'],
      installs: leaves(root, true),
      grants: {
        state: () => ({ status: 'off' }) as never,
        grant: async (pkg, by) => {
          recorded.push({ id: pkg.id, by })
          return undefined as never
        },
      },
    })
    const asked = await market.install('@acme/tasks', undefined)
    expect(asked.needsGrant).toBe(true)
    expect(asked.permissions).toEqual([
      {
        permission: 'redirects.read',
        allows: "See the site's redirects",
        reason: 'Lists the rules',
      },
    ])
    // A grant that is not the whole list installs nothing.
    for (const grant of [[], ['redirects.read', 'redirects.write']])
      expect(
        (await market.install('@acme/tasks', undefined, { isAdmin: true, grant })).needsGrant,
      ).toBe(true)
    expect(calls).toEqual([])
    const outcome = await market.install('@acme/tasks', undefined, {
      isAdmin: true,
      grant: ['redirects.read'],
      by: 'admin@example.com',
    })
    expect(outcome.ok).toBe(true)
    expect(recorded).toEqual([{ id: 'acme-tasks', by: 'admin@example.com' }])
    // One turned off here before stays off, and the restart alone does not start it (story 876).
    expect(outcome.message).toEndWith('is turned off until it is enabled again.')
  })

  test('one with its own back-office code is refused, saying to describe its screens (story 431)', async () => {
    const calls: Call[] = []
    const { market } = marketplace({
      calls,
      server: ['@acme/tasks'],
      field: {
        '@acme/tasks': {
          extensions: [
            { type: 'dashboard', alias: 'acme.d', name: 'D', element: 'src/backoffice/d.js' },
          ],
          permissions: {
            'backoffice.code': 'Shows its dashboard',
            'redirects.read': 'Lists the rules',
          },
        },
      },
    })
    const outcome = await market.install('@acme/tasks', undefined, {
      isAdmin: true,
      grant: ['redirects.read'],
    })
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('describe its screens')
    expect(calls).toEqual([])
  })

  test('one asking for content events, or public routes with no root, is refused by name (story 459)', async () => {
    const calls: Call[] = []
    const { market } = marketplace({
      calls,
      server: ['@acme/tasks'],
      field: {
        '@acme/tasks': {
          permissions: {
            'events.content': 'Hears of publishes',
            'routes.public': 'Answers on the site',
          },
        },
      },
    })
    const outcome = await market.install('@acme/tasks', undefined, {
      isAdmin: true,
      grant: ['events.content', 'routes.public'],
    })
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('"events.content"')
    expect(outcome.message).toContain('declares no "crombolo.root"')
    expect(calls).toEqual([])
  })

  test('a version that asks for more after the listing is removed again', async () => {
    const root = site()
    const calls: Call[] = []
    // The registry says no server half; the version that lands has one.
    const { market } = marketplace({ root, calls, installs: leaves(root, true) })
    const outcome = await market.install('@acme/tasks', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.needsGrant).toBe(true)
    expect(outcome.message).toContain('so it was removed again')
    expect(calls.map((c) => `${c.action} ${c.specifier}`)).toEqual(['add @acme/tasks@1.2.3'])
  })

  test('the version asked for is the one checked, not the latest', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls, server: ['@acme/tasks'] })
    expect((await market.install('@acme/tasks', '^2')).needsGrant).toBe(true)
    expect(calls).toEqual([])
  })

  test('a registry that cannot say what a package holds refuses the install', async () => {
    const calls: Call[] = []
    const { market } = marketplace({ calls, fail: true })
    const outcome = await market.install('@acme/tasks', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('could not say what @acme/tasks contains')
    expect(calls).toEqual([])
  })

  test('a bundle with screens only installs as before, waiting for nothing', async () => {
    const root = site()
    const { market } = marketplace({ root, installs: leaves(root, false) })
    const outcome = await market.install('@acme/tasks', undefined)
    expect(outcome.ok).toBe(true)
    expect(outcome.needsGrant).toBeUndefined()
    expect(outcome.message).toEndWith('to keep it across deployments.')
  })

  test('one that lands with its own back-office code is removed again (story 431)', async () => {
    const root = site()
    const landing = leaves(root, false)
    const { market } = marketplace({
      root,
      installs: () => {
        const done = landing()
        const code = join(root, 'node_modules', '@acme/tasks', 'src', 'backoffice')
        mkdirSync(code, { recursive: true })
        writeFileSync(join(code, 'd.js'), "if (confirm('Sure?')) go()\n")
        return done
      },
    })
    const outcome = await market.install('@acme/tasks', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('was removed again')
    expect(outcome.message).toContain('describe its screens')
  })

  test('never runs install scripts', () => {
    expect(installCommand('add', '@acme/tasks@1.2.3')).toEqual([
      'bun',
      'add',
      '--ignore-scripts',
      '@acme/tasks@1.2.3',
    ])
    expect(installCommand('remove', '@acme/tasks')).toEqual(['bun', 'remove', '@acme/tasks'])
  })
})

describe('the real installer', () => {
  /**
   * `bunInstaller` is the only part of this that touches the filesystem, and
   * the rest of the suite stubs it. Removing a dependency a site does not have
   * exercises the spawn, the working directory and the captured output without
   * reaching a registry.
   */
  test('runs bun in the site directory and reports its exit', async () => {
    const root = site()
    const result = await bunInstaller('remove', 'a-package-that-is-not-there', root)
    expect(result.ok).toBe(true)
    expect(typeof result.output).toBe('string')
    // The site's package.json is still a package.json afterwards.
    const json = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name: string }
    expect(json.name).toBe('a-site')
  })

  test('reports failure rather than throwing when bun cannot do it', async () => {
    const result = await bunInstaller('add', 'a-package-that-is-not-there', join(site(), 'nope'))
    expect(result.ok).toBe(false)
    expect(result.output.length).toBeGreaterThan(0)
  })
})

describe('the name and version rules', () => {
  test('accepts what npm accepts', () => {
    for (const name of ['lodash', '@acme/seo', 'a-b_c.d', '@a/b-c'])
      expect(isValidPackageName(name)).toBe(true)
    for (const name of ['', 'UPPER', '.hidden', '@acme', 'a/b/c', '../x', 'a b'])
      expect(isValidPackageName(name)).toBe(false)
  })

  test('accepts a version or a range, and nothing that looks like a flag', () => {
    for (const version of ['1.0.0', '^2.1', 'latest', '>=1 <2'])
      expect(isValidVersion(version)).toBe(true)
    for (const version of ['', '--production', '; whoami', '`x`', '$(x)'])
      expect(isValidVersion(version)).toBe(false)
  })
})

describe('the endpoints', () => {
  const PACKAGES = `${BACKOFFICE}/crombolo/api/bundles`

  test('need a session', async () => {
    const h = await signedInServer()
    open.push(h)
    const anonymous = await h.server.fetch(new Request(`${ORIGIN}${PACKAGES}/installed`))
    expect(anonymous.status).toBe(401)
  })

  test('need the Packages section', async () => {
    const h = await signedInServer()
    open.push(h)
    // `writer` holds Content and not Packages.
    const writer = await signInAsGroup(h, 'writer')
    expect((await writer.call(`${PACKAGES}/installed`)).status).toBe(403)
  })

  test('list what is installed for someone who holds the section', async () => {
    const h = await signedInServer()
    open.push(h)
    const body = await h.json<{ items: unknown[] }>(`${PACKAGES}/installed`)
    expect(Array.isArray(body.items)).toBe(true)
  })

  test('answer the marketplace with the keyword in play', async () => {
    // A registry nothing answers at, which is the air-gapped case: an empty list
    // and a usable response rather than a failure.
    const h = await signedInServer({ config: { npmRegistry: UNREACHABLE } })
    open.push(h)
    const body = await h.json<{
      keyword: string
      url: string
      items: unknown[]
      problem: string
    }>(`${PACKAGES}/marketplace`)
    expect(body.problem).toBe("npm couldn't be reached. Try again later.")
    expect(body.keyword).toBe('crombolo-extension')
    expect(body.url).toContain('crombolo-extension')
    expect(Array.isArray(body.items)).toBe(true)
  })

  test('carry where installs happen only while runtime installs are off (story 181)', async () => {
    const elsewhere = {
      message: 'Bundles are added in your hosting dashboard.',
      url: 'https://host.example/bundles',
    }
    const off = await signedInServer({
      config: { runtimeInstalls: false, installsElsewhere: elsewhere, npmRegistry: UNREACHABLE },
    })
    open.push(off)
    for (const action of ['marketplace', 'installed'])
      expect(
        await off.json<{ installs: boolean; installsElsewhere: unknown }>(`${PACKAGES}/${action}`),
        action,
      ).toMatchObject({ installs: false, installsElsewhere: elsewhere })
    // Unset, or with installs on, today's wording stays.
    const on = await signedInServer({
      config: { installsElsewhere: elsewhere, npmRegistry: UNREACHABLE },
    })
    open.push(on)
    expect(
      (await on.json<{ installsElsewhere: unknown }>(`${PACKAGES}/marketplace`)).installsElsewhere,
    ).toBeNull()
  })

  test('refuse a bad install name with a 400 and a reason', async () => {
    const h = await signedInServer()
    open.push(h)
    const response = await h.post(`${PACKAGES}/install`, { name: '../../etc/passwd' })
    expect(response.status).toBe(400)
    expect(((await response.json()) as { message: string }).message).toContain('not a package name')
  })

  test('refuse an extension that asks for permissions without the grant, and write no entry (story 308)', async () => {
    const npm = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          'dist-tags': { latest: '1.2.3' },
          versions: {
            '1.2.3': manifest('@acme/tasks', '1.2.3', {
              server: 'serve',
              schemaVersion: 6,
              permissions: { 'redirects.read': 'Lists the rules' },
            }),
          },
        }),
    })
    try {
      const h = await signedInServer({ config: { npmRegistry: `http://localhost:${npm.port}` } })
      open.push(h)
      const log = new AuditLog(h.server.db)
      const floor = (await log.page({}, { limit: 1 })).items[0]?.id ?? 0
      const response = await h.post(`${PACKAGES}/install`, { name: '@acme/tasks' })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ ok: false, needsGrant: true })
      const entries = await log.page({ category: 'system' }, { after: floor, limit: 10 })
      expect(entries.items.filter((e) => e.entityType === 'Bundle')).toEqual([])
    } finally {
      npm.stop(true)
    }
  })

  test('record an uninstall once, naming the package (story 194)', async () => {
    const h = await signedInServer({ config: { siteDir: site() } })
    open.push(h)
    const log = new AuditLog(h.server.db)
    const floor = (await log.page({}, { limit: 1 })).items[0]?.id ?? 0
    const response = await h.post(`${PACKAGES}/uninstall`, { name: '@acme/tasks' })
    expect(response.status).toBe(200)
    const entries = (await log.page({}, { after: floor, limit: 10 })).items.filter(
      (e) => e.entityType === 'Bundle',
    )
    expect(entries.map((e) => [e.action, e.entityName])).toEqual([['Uninstall', '@acme/tasks']])
  })

  test('an unknown packages route is a 404', async () => {
    const h = await signedInServer()
    open.push(h)
    expect((await h.call(`${PACKAGES}/nonsense`)).status).toBe(404)
  })
})

describe('a version that says nothing of why it asks (story 308)', () => {
  test('is refused for a new install, and nothing is added', async () => {
    const npm = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': manifest('@acme/old', '1.0.0', {
              server: 'serve',
              schemaVersion: 3,
              permissions: ['redirects.read'],
            }),
          },
        }),
    })
    try {
      const calls: Call[] = []
      const root = site()
      const market = createMarketplace({
        registry: `http://localhost:${npm.port}`,
        keyword: 'crombolo-bundle',
        marketplaceUrl: 'https://example.com',
        extensions: createExtensionRegistry(root, { cache: false }),
        siteDir: root,
        install: async (action, specifier, siteDir) => {
          calls.push({ action, specifier, siteDir })
          return { ok: true, output: '' }
        },
      })
      const outcome = await market.install('@acme/old', undefined, {
        isAdmin: true,
        grant: ['redirects.read'],
      })
      expect(outcome.ok).toBe(false)
      expect(outcome.message).toContain('bundle schema 3')
      expect(calls).toEqual([])
    } finally {
      npm.stop(true)
    }
  })
})

describe('a site package on a registry (story 306)', () => {
  test('is never installed, and nothing is added', async () => {
    const calls: Call[] = []
    const { market } = marketplace({
      hits: ['@acme/whole-site'],
      sitePackages: ['@acme/whole-site'],
      calls,
    })
    const outcome = await market.install('@acme/whole-site', undefined)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('is a site package')
    expect(calls).toEqual([])
    expect(((await market.inspect('@acme/whole-site')) as { message?: string }).message).toContain(
      'site package',
    )
  })
})

describe('an extension whose page templates sit in a site layout (story 312)', () => {
  test('the grant asks which, offering the site’s layouts and its suggestion when the site has it', async () => {
    const root = site()
    const components = join(root, 'components')
    mkdirSync(join(components, 'shared'), { recursive: true })
    mkdirSync(join(components, 'content-types'), { recursive: true })
    writeFileSync(join(components, 'shared', 'layout.tsx'), 'export default () => null\n')
    writeFileSync(join(components, 'content-types', 'quote.tsx'), 'export default () => null\n')
    const asking = (suggested: string) =>
      marketplace({
        root,
        server: ['@acme/tasks'],
        componentsDir: components,
        field: {
          '@acme/tasks': {
            settings: { layout: { label: 'Its layout', type: 'layout', default: suggested } },
          },
        },
      }).market.install('@acme/tasks', undefined)
    expect((await asking('shared/layout')).layout).toEqual({
      key: 'layout',
      label: 'Its layout',
      values: ['shared/layout'],
      suggested: 'shared/layout',
    })
    expect((await asking('layout')).layout).toEqual({
      key: 'layout',
      label: 'Its layout',
      values: ['shared/layout'],
    })
  })
})
