/**
 * Story 459, before an extension runs: its root, declared well; headless work and content
 * events refused by name; public routes or shipped pages with no root refused; a site route
 * outside its root refused. `extension check` says each, as an install does.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  extensionShapeProblems,
  rootParentPath,
  rootShapeProblems,
  shipsPages,
  underRoot,
  validateBundlePackage,
} from '@crombolo/backoffice-host'
import { extensionPackageProblems, extensionSourceProblems, VERSION } from '@crombolo/server'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const CLI = resolve(import.meta.dir, '..', 'packages/cli/bin/crombolo.ts')

/** A package directory: its `crombolo` field, its server half's source, and its nodes. */
function packageWith(
  field: Record<string, unknown>,
  source = 'export function shop() { return { id: "shop", section: "content", capabilities: [] } }\n',
  nodes: Record<string, unknown>[] = [],
): string {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'extension-shape-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'src', 'server'), { recursive: true })
  writeFileSync(join(dir, 'src', 'server', 'index.js'), source)
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: '@acme/shop',
      version: '1.0.0',
      exports: './src/server/index.js',
      peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
      crombolo: {
        bundleType: 'extension',
        id: 'shop',
        server: 'shop',
        schemaVersion: 6,
        permissions: {},
        ...field,
      },
    }),
  )
  if (nodes.length > 0) {
    mkdirSync(join(dir, 'nodes'), { recursive: true })
    for (const node of nodes)
      writeFileSync(join(dir, 'nodes', `${node.key}.json`), JSON.stringify(node))
  }
  return dir
}

describe('an extension’s root (story 459)', () => {
  test('is a path below the home and a content type', () => {
    expect(
      rootShapeProblems({ bundleType: 'extension', root: { path: '/shop', type: 'shopRoot' } }),
    ).toEqual([])
    expect(
      rootShapeProblems({ bundleType: 'extension', root: { path: '/docs/api', type: 'page' } }),
    ).toEqual([])
    for (const path of ['/', 'shop', '/Shop', '/shop/', '/a b'])
      expect(
        rootShapeProblems({ bundleType: 'extension', root: { path, type: 'page' } }).join(),
      ).toContain('"crombolo.root.path"')
    expect(
      rootShapeProblems({ bundleType: 'extension', root: { path: '/shop' } }).join(),
    ).toContain('"crombolo.root.type"')
    expect(rootShapeProblems({ bundleType: 'extension', root: '/shop' }).join()).toContain(
      '"crombolo.root" is the path it owns',
    )
    expect(rootParentPath('/shop')).toBe('/')
    expect(rootParentPath('/docs/api')).toBe('/docs')
    expect(underRoot('/shop', '/shop')).toBe(true)
    expect(underRoot('/shop', '/shop/cart/:id')).toBe(true)
    expect(underRoot('/shop', '/shopping')).toBe(false)
  })

  test('a malformed one makes it no bundle', () => {
    const dir = packageWith({ root: { path: 'shop', type: 'page' } })
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    expect(validateBundlePackage(json, dir).join()).toContain('"crombolo.root.path"')
  })
})

describe('what it may no longer declare (story 459)', () => {
  test('content events are refused by name', () => {
    expect(
      extensionShapeProblems({
        bundleType: 'extension',
        permissions: { 'events.content': 'Hears of publishes' },
      }).join(),
    ).toContain('it asks for "events.content", and an extension no longer runs when pages change')
  })

  test('public routes or shipped pages need a root; one with neither needs none', () => {
    expect(
      extensionShapeProblems({
        bundleType: 'extension',
        permissions: { 'routes.public': 'Answers on the site' },
      }).join(),
    ).toContain('it answers routes on the site ("routes.public") and declares no "crombolo.root"')
    const pages = packageWith({ content: true }, undefined, [
      { key: 'a8d4c2f0-0000-4000-8000-000000000001', kind: 'document', parent: null },
    ])
    expect(shipsPages(pages)).toBe(true)
    expect(
      extensionShapeProblems({ bundleType: 'extension', content: true }, pages).join(),
    ).toContain('it ships pages and declares no "crombolo.root"')
    expect(
      extensionShapeProblems(
        { bundleType: 'extension', content: true, root: { path: '/shop', type: 'page' } },
        pages,
      ),
    ).toEqual([])
    // Screens, back-office routes and components only: no root.
    expect(
      extensionShapeProblems({ bundleType: 'extension', permissions: { templates: 'x' } }),
    ).toEqual([])
  })

  test('jobs, schedules, content event handlers and a route outside its root are found in its source', () => {
    const dir = packageWith(
      { root: { path: '/shop', type: 'page' } },
      `import { route } from '@crombolo/extension'
export function shop() {
  return {
    id: 'shop', section: 'content', capabilities: [],
    jobs: { sweep() {} },
    schedules: [{ job: 'sweep', cron: '0 * * * *' }],
    events: { 'Crombolo.ContentPublished': () => {} },
    routes: [route('/shop/cart', { GET: () => new Response('') }), route('/elsewhere', { GET: () => new Response('') }), route('stats', { GET: () => new Response('') }, { audience: 'backoffice' })],
  }
}
`,
    )
    const problems = extensionSourceProblems(dir, '/shop')
    expect(problems).toEqual([
      expect.stringContaining(
        'src/server/index.js declares jobs, schedules, content event handlers, and an extension no longer runs work with nobody behind it',
      ),
      'src/server/index.js answers /elsewhere on the site, which is outside its root, /shop',
    ])
    expect(extensionSourceProblems(dir, undefined).join()).toContain(
      'answers /shop/cart on the site, and the package declares no "crombolo.root"',
    )
  })

  test('extension check says each, and passes one that declares nothing it may not', () => {
    const refused = packageWith(
      { permissions: { 'events.content': 'Hears of publishes', 'routes.public': 'Answers' } },
      `export function shop() { return { id: 'shop', section: 'content', capabilities: [], jobs: { a() {} } } }\n`,
    )
    const run = Bun.spawnSync(['bun', CLI, 'extension', 'check', refused, '-o', 'json'], {
      stdin: 'ignore',
    })
    const said = `${run.stdout}${run.stderr}`
    expect(run.exitCode).not.toBe(0)
    expect(said).toContain('events.content')
    expect(said).toContain('declares no \\"crombolo.root\\"')
    expect(said).toContain('declares jobs')
    expect(
      extensionPackageProblems(refused, {
        bundleType: 'extension',
        permissions: { 'events.content': 'x' },
      }).length,
    ).toBeGreaterThan(0)

    const fine = packageWith({})
    const passed = Bun.spawnSync(['bun', CLI, 'extension', 'check', fine], { stdin: 'ignore' })
    expect(passed.exitCode, `${passed.stdout}${passed.stderr}`).toBe(0)
  }, 60_000)
})
