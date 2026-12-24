/**
 * Story 773: the examples in the demo's Server code guide, written into a site as each names its
 * file, type-checked as a site would be, checked as `crombolo components check` does, and listed.
 * The guide's Spanish holds the same code: `docsSections` refuses it otherwise.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DOCS_DIR } from '../scripts/docs-site.ts'
import { ROOT } from '../scripts/packages.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const GUIDE = readFileSync(join(DOCS_DIR, 'guides', 'server-code.md'), 'utf8')

/** Each block of code by its file: the one it names, or where the guide says one that names none goes. */
function examples(): Map<string, string> {
  const files = new Map<string, string>()
  for (const [, text = ''] of GUIDE.matchAll(/^```ts\n([\s\S]*?)^```/gm)) {
    const named = /^\/\/ (components\/\S+)/.exec(text)?.[1]
    const file = text.includes('defineConfig(') ? 'crombolo.config.ts' : 'components/routes/sold.ts'
    expect(files.has(named ?? file), named ?? file).toBe(false)
    files.set(named ?? file, text)
  }
  return files
}

let site: LocalSite

beforeAll(async () => {
  site = localSite('docs-server-code')
  const own = (await Bun.file(join(ROOT, 'apps/site/tsconfig.json')).json()) as {
    compilerOptions: Record<string, unknown>
  }
  writeFileSync(
    join(site.dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: own.compilerOptions,
      include: ['components', 'schema', 'crombolo.config.ts'],
    }),
  )
  for (const [file, text] of [
    ...examples(),
    ['package.json', '{ "name": "site", "type": "module" }\n'] as const,
  ]) {
    mkdirSync(dirname(join(site.dir, file)), { recursive: true })
    writeFileSync(join(site.dir, file), text)
  }
})
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('the Server code guide', () => {
  test('has the files it names', () => {
    expect([...examples().keys()].sort()).toEqual([
      'components/actions/notes.ts',
      'components/middleware/membersPages.ts',
      'components/middleware/oldShop.ts',
      'components/routes/orders.ts',
      'components/routes/sold.ts',
      'crombolo.config.ts',
    ])
  })

  test('its examples type-check, and `components check` passes them', () => {
    const tsc = Bun.spawnSync(['bun', 'node_modules/typescript/bin/tsc', '-p', site.dir], {
      cwd: ROOT,
    })
    expect(tsc.stdout.toString().trim()).toBe('')
    expect(tsc.exitCode).toBe(0)
    const checked = cli(site, ['components', 'check'])
    expect(checked.code, checked.out + checked.err).toBe(0)
  }, 60_000)

  test('its routes and middleware are listed as it says', () => {
    const routes = cli(site, ['components', 'list', '--routes'])
    expect(routes.code, routes.err).toBe(0)
    for (const said of ['/api/orders/:loaf', 'Customers', '/api/sold/:loaf'])
      expect(routes.out).toContain(said)
    const middleware = cli(site, ['components', 'list', '--middleware'])
    expect(middleware.code, middleware.err).toBe(0)
    for (const said of ['Old shop', '/shop/:path*', 'Members’ pages', '/members/:path*'])
      expect(middleware.out).toContain(said)
  }, 60_000)
})
